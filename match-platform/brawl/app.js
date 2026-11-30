/* brawl/app.js — 大乱斗前端（页面内录分，不依赖 prompt/alert） */
(function () {
  'use strict';
  const E = window.DaLuanDouEngine, A = window.Award;
  const $ = id => document.getElementById(id);
  const STORE_KEY = 'dld_state_v1';
  const BOARD_KEY = 'dld_board_v1';

  let state = null, board = null, _sp = null, _clearArmed = false;

  // 页面内提示，替代浏览器 alert（预览面板 / 部分手机浏览器会拦截原生弹窗）
  function toast(msg) {
    const t = $('toast');
    if (!t) { console.log(msg); return; }
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { t.style.display = 'none'; }, 3200);
  }

  function freshState() {
    return {
      players: [], partnerHist: {}, byeCounts: {},
      rounds: [], current: 0, totalRounds: 5,
      config: { rule: '21x1', courts: 2, handicap: true, mode: 'pure' },
      eventLabel: '', eventDate: new Date().toISOString().slice(0, 10)
    };
  }
  const BAK_KEY = STORE_KEY + '_bak';
  function save() {
    try {
      const cur = localStorage.getItem(STORE_KEY);
      if (cur && cur !== JSON.stringify(state)) localStorage.setItem(BAK_KEY, cur); // 保留上一份，防误清空
    } catch (e) {}
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  }
  function saveBoard() { localStorage.setItem(BOARD_KEY, JSON.stringify(board)); }
  function load() {
    try {
      let s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (!s) s = JSON.parse(localStorage.getItem(BAK_KEY)); // 主记录被清时从备份恢复
      if (s) state = s;
      const b = JSON.parse(localStorage.getItem(BOARD_KEY)); board = b || { seasons: {} };
    } catch (e) {}
    if (!state) state = freshState();
    if (!board) board = { seasons: {} };
  }
  function hasLive() { return state.rounds.length > 0 && state.rounds.some(r => r.some(m => m.result)); }

  function addPlayer() {
    const name = $('pname').value.trim(); const gender = $('pgender').value;
    if (!name) return;
    state.players.push({ id: 'u' + Date.now() + Math.floor(Math.random() * 999), name, gender });
    $('pname').value = ''; save(); renderPlayers();
  }
  function delPlayer(id) { state.players = state.players.filter(p => p.id !== id); save(); renderPlayers(); }
  function renderPlayers() {
    $('plist').innerHTML = state.players.map(p =>
      `<span class="chip">${p.name}<small>${p.gender}</small> <a onclick="delPlayer('${p.id}')">✕</a></span>`).join('');
    $('pcount').textContent = state.players.length;
  }

  let _startArmed = false;
  function startEvent() {
    if (hasLive() && !_startArmed) {
      _startArmed = true;
      toast('已有进行中的比赛！再点一次「开始比赛」会清空全部当前比分，点「继续上次的比赛」可返回');
      setTimeout(() => { _startArmed = false; }, 4000);
      return;
    }
    _startArmed = false;
    if (state.players.length < 4) return toast('至少 4 人才能开赛');
    state.config.rule = $('rule').value;
    state.config.courts = parseInt($('courts').value, 10) || 0;
    state.config.handicap = $('handicap').checked;
    state.config.mode = $('mode').value;
    state.totalRounds = parseInt($('rounds').value, 10) || 5;
    state.eventLabel = $('eventLabel').value.trim() || '大乱斗常规赛';
    state.eventDate = $('eventDate').value || new Date().toISOString().slice(0, 10);
    state.partnerHist = {}; state.byeCounts = {}; state.rounds = []; state.current = 0;
    const res = E.generateRound(state.players, {}, state.partnerHist, state.byeCounts, 1, state.config.courts, state.config.handicap, state.config.mode);
    if (res.error) return toast(res.error);
    state.rounds.push(res.matches); state.current = 1;
    closeScorePad(); save(); show('play'); renderRound();
  }

  function nextRound() {
    const cur = state.rounds[state.current - 1];
    if (cur.some(m => !m.result)) {
      toast('本轮还有比赛没录分，先点对应场次的「录分」');
      return;
    }
    if (state.current >= state.totalRounds) {
      toast('已是最后一轮，点「结算并并入常驻榜」');
      return;
    }
    const st = E.computeStandings(state.players, state.rounds.flat());
    const res = E.generateRound(state.players, st, state.partnerHist, state.byeCounts, state.current + 1, state.config.courts, state.config.handicap, state.config.mode);
    if (res.error) return toast(res.error);
    state.rounds.push(res.matches); state.current++;
    closeScorePad(); save(); renderRound();
  }

  // 点「录分」→ 展开页面内输入面板（不再用 prompt）
  function recordScore(ri, mi) {
    const m = state.rounds[ri][mi];
    if (!m) return;
    _sp = { ri: ri, mi: mi };
    $('spVs').textContent = m.a.map(nameOf).join('+') + '  VS  ' + m.b.map(nameOf).join('+');
    $('spALab').textContent = 'A队';
    $('spBLab').textContent = 'B队';
    $('spHint').textContent = '填记分牌上的最终分数，谁先到 ' + E.RULES[state.config.rule].target + ' 分谁赢' +
      (m.aStart || m.bStart ? '（本场开局 ' + m.aStart + ':' + m.bStart + '，起分已算在记分牌里）' : '') +
      '。21 分制须净胜 2 分，30:29 封顶。';
    $('spAscore').value = m.result ? m.result.aPoints : '';
    $('spBscore').value = m.result ? m.result.bPoints : '';
    $('scorePad').style.display = 'block';
    setTimeout(() => { try { $('spAscore').focus(); } catch (e) {} }, 40);
  }
  function closeScorePad() {
    _sp = null;
    const pad = $('scorePad');
    if (pad) pad.style.display = 'none';
  }
  function saveScore() {
    if (!_sp) return toast('请先点某场比赛的「录分」');
    const m = state.rounds[_sp.ri][_sp.mi];
    const a = parseInt($('spAscore').value, 10);
    const b = parseInt($('spBscore').value, 10);
    if (isNaN(a) || isNaN(b)) return toast('请填写双方得分');
    const rule = E.RULES[state.config.rule];
    const err = E.validateGame(a, b, m.aStart, m.bStart, rule);
    if (err) return toast('比分非法：' + err);
    m.result = { winner: a > b ? 'a' : 'b', aPoints: a, bPoints: b };
    closeScorePad(); save(); renderRound();
    toast('比分已保存');
  }

  function renderRound() {
    const cur = state.rounds[state.current - 1];
    $('roundTitle').textContent = `第 ${state.current} / ${state.totalRounds} 轮`;
    $('roundBody').innerHTML = cur.map((m, mi) => {
      const ra = m.a.map(id => nameOf(id)).join('+');
      const rb = m.b.map(id => nameOf(id)).join('+');
      const ha = m.aStart ? ` (让${m.aStart})` : '';
      const hb = m.bStart ? ` (让${m.bStart})` : '';
      const sc = m.result ? `<b>${m.result.aPoints}</b> : <b>${m.result.bPoints}</b> ✅ <button onclick="recordScore(${state.current - 1},${mi})">改分</button>` : `<button onclick="recordScore(${state.current - 1},${mi})">录分</button>`;
      const court = m.court ? `台${m.court}` : '练习';
      return `<div class="match"><span class="court">${court}</span><span class="ta">${ra}${ha}</span><span class="vs">VS</span><span class="tb">${rb}${hb}</span><span class="sc">${sc}</span></div>`;
    }).join('');
    const rk = E.ranking(state.players, state.rounds.flat());
    $('liveRank').innerHTML = rk.map(r =>
      `<div class="row"><span class="rk">${r.rank}</span><span class="nm">${r.name}</span><span class="st">${r.wins}胜${r.losses}负 净${r.net}</span></div>`).join('');
    $('nextBtn').disabled = state.current >= state.totalRounds;
    $('finishBtn').style.display = state.current >= state.totalRounds ? 'inline-block' : 'none';
    save();
  }
  function nameOf(id) { const p = state.players.find(x => x.id === id); return p ? p.name : '?'; }

  function finalize() {
    const cur = state.rounds[state.current - 1];
    if (cur.some(m => !m.result)) return toast('还有比赛没录分，不能结算');
    const stats = E.eventStats(state.players, state.rounds.flat());
    const d = new Date(state.eventDate);
    ['all', 'year', 'month', 'week'].forEach(scope => {
      const key = E.seasonKeyFor(d, scope);
      const labelMap = { all: '总榜', year: d.getFullYear() + '年度', month: (d.getMonth() + 1) + '月', week: key + '周' };
      E.foldEvent(board, key, stats, labelMap[scope]);
    });
    saveBoard();
    const rk = E.ranking(state.players, state.rounds.flat());
    const svg = A.buildAwardSVG(rk.slice(0, 3), { title: state.eventLabel, date: state.eventDate, venue: '星羿羽毛球馆 · 九江开发区', theme: 'brawl', tag: '以球会友 · 随机配对 · 积分常驻' });
    showSVG(svg, '大乱斗颁奖_' + state.eventDate);
    toast('本场已并入常驻榜（总/年/月/周），颁奖图已生成');
  }

  function renderBoard() {
    const scope = $('boardScope').value;
    const key = scope === 'all' ? 'all' : E.seasonKeyFor(new Date(), scope);
    const list = E.getBoard(board, key);
    $('boardList').innerHTML = list.length ? list.map(r =>
      `<div class="row"><span class="rk">${r.rank}</span><span class="nm">${r.name}</span><span class="st">${r.wins}胜${r.losses}负 净${r.net} · ${r.events}场</span></div>`).join('') : '<p style="color:#8fb7a3">该周期还没有比赛数据</p>';
    $('boardTitle').textContent = (board.seasons[key] && board.seasons[key].label) || '常驻榜';
  }
  function exportBoardImg() {
    const scope = $('boardScope').value;
    const key = scope === 'all' ? 'all' : E.seasonKeyFor(new Date(), scope);
    const list = E.getBoard(board, key);
    const scopeLabel = { all: '总榜', year: new Date().getFullYear() + '年度榜', month: (new Date().getMonth() + 1) + '月度榜', week: '本周榜' }[scope];
    const svg = A.buildBoardSVG(list, { title: '大乱斗 · 积分常驻榜', scope: scopeLabel, theme: 'brawl' });
    showSVG(svg, '大乱斗常驻榜_' + scope);
  }
  function clearBoard() {
    if (!_clearArmed) {
      _clearArmed = true;
      toast('再点一次「清空」确认，3 秒内有效');
      setTimeout(() => { _clearArmed = false; }, 3000);
      return;
    }
    _clearArmed = false;
    board = { seasons: {} }; saveBoard(); renderBoard();
    toast('常驻榜已清空');
  }

  let lastSVG = '';
  function showSVG(svg, fname) {
    lastSVG = svg;
    $('svgPreview').innerHTML = svg;
    $('svgDownload').onclick = () => A.downloadPNG(svg, (fname || 'award') + '.png');
    show('award');
  }

  function show(tab) {
    ['setup', 'play', 'board', 'award'].forEach(t => $('tab-' + t).style.display = (t === tab ? '' : 'none'));
    if (tab !== 'play') closeScorePad();
    if (tab === 'board') renderBoard();
  }

  function resumeEvent() { show('play'); renderRound(); toast('已回到上次比赛：第 ' + state.current + ' 轮'); }
  function exportState() {
    const box = $('stateIO'); box.style.display = 'block';
    const txt = JSON.stringify({ v: 1, state: state, board: board, at: new Date().toISOString() });
    $('stateText').value = txt;
    $('stateHint').textContent = '已生成备份码，复制整段文字存到备忘录；换手机或清缓存后粘贴回来点「恢复」。';
    $('stateText').focus(); $('stateText').select();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(
        () => toast('备份码已复制，粘贴到备忘录保存'),
        () => toast('请长按文本框全选复制')
      );
    } else toast('请长按文本框全选复制');
  }
  function importState() {
    $('stateIO').style.display = 'block';
    $('stateText').value = '';
    $('stateHint').textContent = '把之前复制的备份码粘贴到下面，再点「恢复」。';
    $('stateText').focus(); toast('粘贴备份码后点「恢复」');
  }
  function closeStateIO() { $('stateIO').style.display = 'none'; }
  function doRestore() {
    try {
      const d = JSON.parse($('stateText').value.trim());
      if (!d || !d.state || !Array.isArray(d.state.rounds)) throw new Error('备份码格式不对');
      state = d.state; if (d.board) board = d.board;
      save(); saveBoard(); renderPlayers(); show('play'); renderRound();
      toast('已恢复比赛：第 ' + state.current + ' 轮 / ' + state.rounds.length + ' 轮数据');
    } catch (e) { toast('恢复失败：' + e.message); }
  }

  window.addPlayer = addPlayer; window.delPlayer = delPlayer;
  window.startEvent = startEvent; window.nextRound = nextRound;
  window.recordScore = recordScore; window.saveScore = saveScore; window.closeScorePad = closeScorePad;
  window.finalize = finalize; window.toast = toast;
  window.renderBoard = renderBoard; window.exportBoardImg = exportBoardImg; window.clearBoard = clearBoard;
  window.show = show; window.resumeEvent = resumeEvent;
  window.exportState = exportState; window.importState = importState;
  window.doRestore = doRestore; window.closeStateIO = closeStateIO;

  if (!document.getElementById('eventDate').value) document.getElementById('eventDate').value = new Date().toISOString().slice(0, 10);
  const navMap = { setup: 'nav-setup', play: 'nav-play', board: 'nav-board', award: 'nav-award' };
  new MutationObserver(() => Object.keys(navMap).forEach(k => document.getElementById(navMap[k]).classList.toggle('active', $('tab-' + k).style.display !== 'none'))).observe(document.body, { attributes: true, subtree: true });
  load(); renderPlayers();
  if (hasLive()) {
    $('resumeBtn').style.display = 'inline-block';
    show('play'); renderRound();
    setTimeout(() => toast('已自动恢复上次比赛：第 ' + state.current + ' 轮'), 300);
  } else {
    show('setup');
  }
})();
