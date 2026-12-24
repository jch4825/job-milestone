/**
 * 입력 관리
 *  - 키보드: Space / Enter / → 로 대사 넘기기, 1~4 숫자로 카드 고르기
 *  - 스위치 자동 스캔: 화면의 버튼을 차례로 강조하고, 스위치(Space/Enter/클릭) 한 번으로 선택
 *  - 포커스 범위(scope): 가장 위에 열린 창 안에서만 이동
 */

import { store } from './store.js';
import { bus } from './bus.js';

const scopes = [];
let advanceHandler = null;
let scanTimer = null;
let scanIndex = -1;

function topScope() {
  // 되감기·나가기로 지워진 창(화면에서 떨어져 나간 요소)은 건너뜀: popScope 를 못 한 범위가 남아도 키보드·스캔이 살아 있게
  for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].isConnected) return scopes[i];
  return document.getElementById('screen');
}

function visible(el) {
  if (!el || el.disabled) return false;
  if (el.closest('[hidden], .is-hidden')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function scanTargets() {
  const scope = topScope();
  const list = [...scope.querySelectorAll('button, [data-scan], input, textarea, select')].filter(visible);
  // 대사 대기 중이면 대사창을 맨 앞에
  return list;
}

function clearScanMark() {
  document.querySelectorAll('.scan-on').forEach((el) => el.classList.remove('scan-on'));
}

/**
 * 초점을 옮긴 버튼이 보이게 목록 상자만 굴림(브라우저의 focus·scrollIntoView 는 게임 판(#screen)까지 밀 수 있음).
 * 게임 판은 화면 크기에 맞춰 줄여 그리므로(scale.js) 화면에서 잰 거리를 그 비율로 나눔
 */
export function reveal(el) {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    const st = getComputedStyle(box);
    if (!/(auto|scroll)/.test(st.overflowY) || box.scrollHeight <= box.clientHeight + 1) continue;
    const r = el.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const k = box.offsetHeight ? br.height / box.offsetHeight : 1;
    const pad = 16 * k;
    if (r.top < br.top + pad) box.scrollTop -= (br.top + pad - r.top) / k;
    else if (r.bottom > br.bottom - pad) box.scrollTop += (r.bottom - (br.bottom - pad)) / k;
  }
}

function scanStep() {
  const list = scanTargets();
  if (!list.length) { clearScanMark(); return; }
  scanIndex = (scanIndex + 1) % list.length;
  clearScanMark();
  const el = list[scanIndex];
  el.classList.add('scan-on');
  el.focus({ preventScroll: true });
  reveal(el);
  bus.emit('scan-focus', el);
}

export const input = {
  init() {
    document.addEventListener('keydown', (e) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (e.key === 'Escape' && !e.isComposing) bus.emit('escape'); // 글자를 쓰는 창(학생 추가·번호 바꾸기)도 Esc 로 닫힘
        return;
      }

      // 스캔 모드: 스위치 = 현재 강조된 것 누르기 (강조가 없으면 대사 넘기기). 맨 위 창 안의 강조만(가려진 아래 화면의 버튼은 누르지 않음)
      if (store.settings().scan && (e.key === ' ' || e.key === 'Enter')) {
        const on = topScope().querySelector('.scan-on');
        e.preventDefault();
        if (on && document.contains(on) && visible(on)) { on.click(); scanIndex = -1; }
        else if (advanceHandler) advanceHandler('key');
        return;
      }

      const ae = document.activeElement;
      const onButton = ae && ae !== document.body && (ae.tagName === 'BUTTON' || ae.getAttribute('role') === 'button') && !ae.classList.contains('dlg');

      if ((e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight' || e.key === 'PageDown') && !onButton) {
        if (advanceHandler && advanceHandler('key')) e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        bus.emit('escape');
        return;
      }
      // 숫자키로 카드 고르기(카드는 자기 창이 맨 위일 때만: input.isTop). Ctrl+1 같은 브라우저 단축키는 그대로
      if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        bus.emit('number-key', Number(e.key));
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const list = [...topScope().querySelectorAll('button')].filter(visible);
        const i = list.indexOf(document.activeElement);
        if (i >= 0 && list.length > 1) {
          const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
          const to = list[(i + d + list.length) % list.length];
          to.focus({ preventScroll: true });
          reveal(to);
          e.preventDefault();
        }
      }
    });

    bus.on('settings', (s) => input.applyScan(s));
    // 학생을 바꾸거나 기록을 불러오면 그 학생의 스캔 설정으로
    bus.on('profile', () => input.applyScan(store.settings()));
    input.applyScan(store.settings());
  },

  /** 대사 넘기기 처리 함수 등록 (true 를 돌려주면 처리됨) */
  setAdvanceHandler(fn) { advanceHandler = fn; },

  pushScope(el) {
    for (let i = scopes.length - 1; i >= 0; i--) if (!scopes[i].isConnected) scopes.splice(i, 1); // 지워진 창의 범위는 버림
    scopes.push(el);
    scanIndex = -1;
    clearScanMark(); // 새 창이 열리면 아래 화면의 강조는 지움(다음 박자 전에 스위치를 눌러도 가려진 버튼을 누르지 않게)
  },
  /** 이 창이 맨 위 범위인지(숫자키 카드 고르기: 멈춤·설정·수첩·말 사전 뒤의 카드는 고르지 않음) */
  isTop(el) { return topScope() === el; },
  popScope(el) {
    const i = scopes.lastIndexOf(el);
    if (i >= 0) scopes.splice(i, 1);
    scanIndex = -1;
    clearScanMark();
  },

  applyScan(s) {
    clearInterval(scanTimer);
    clearScanMark();
    scanIndex = -1;
    if (s.scan) scanTimer = setInterval(scanStep, Math.max(0.8, Number(s.scanSpeed) || 1.8) * 1000);
  },

  /**
   * 창이 닫힌 뒤: 초점이 사라졌으면 지금 맨 위 창(카드·미니게임 등)으로 돌려줌. prev(창을 연 버튼)가 그 안에 있으면 거기로.
   * 대사 중(창 없음)이면 그대로 둠(Space 가 대사를 넘겨야 함). 미니게임은 머리글의 [그만하기]가 아니라 놀이 칸으로
   */
  refocus(prev = null) {
    const top = topScope();
    if (!top || top.id === 'screen' || top.contains(document.activeElement)) return;
    if (prev && top.contains(prev) && visible(prev)) { prev.focus({ preventScroll: true }); return; }
    if (!input.focusFirst(top.querySelector('.mg-body'))) input.focusFirst(top);
  },

  /** 새 버튼 묶음이 나타났을 때 첫 버튼에 초점 */
  focusFirst(container) {
    // 숨긴 버튼(hidden·is-hidden·화면에 없는 것)은 건너뜀. 나타나는 중이라 아직 투명한 버튼(카드)은 셈
    const el = [...(container?.querySelectorAll('button:not([disabled])') || [])]
      .find((b) => !b.closest('[hidden], .is-hidden') && b.getClientRects().length > 0);
    scanIndex = -1;
    if (!el) return false;
    el.focus({ preventScroll: true });
    return true;
  },
};
