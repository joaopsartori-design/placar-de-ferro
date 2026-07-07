(function () {
  'use strict';

  var STORAGE_KEY = 'placarDeFerro:data:v1';
  var WEIGHT_GROUPS = ['peito', 'costas', 'perna', 'braco', 'ombro', 'outros'];
  var ALL_GROUPS = WEIGHT_GROUPS.concat(['cardio']);
  var GROUP_LABELS = {
    peito: 'Peito', costas: 'Costas', perna: 'Perna',
    braco: 'Braço', ombro: 'Ombro', outros: 'Outros', cardio: 'Cardio'
  };
  var PERIOD_DAYS = { week: 7, quinzena: 14, mes: 28 };
  var PERIOD_LABELS = { week: 'Semanal', quinzena: 'Quinzenal', mes: 'Mensal' };

  // ---------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function startOfDayLocal(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function startOfWeekLocal(d) {
    var s = startOfDayLocal(d);
    s.setDate(s.getDate() - s.getDay());
    return s;
  }

  function addDays(d, n) {
    var r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

  function parseDateOnly(str) {
    var parts = str.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }

  function fmtInt(n) {
    return Math.round(n).toLocaleString('pt-BR');
  }

  function fmtDateShort(ts) {
    var d = new Date(ts);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }

  function fmtDateFull(ts) {
    var d = new Date(ts);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  // ---------------------------------------------------------------------
  // Data model
  // ---------------------------------------------------------------------
  function emptyGroup() { return { sets: [], total: 0 }; }
  function emptyCardio() { return { entries: [], totalMinutes: 0 }; }

  function newSession(opts) {
    opts = opts || {};
    var groups = {};
    WEIGHT_GROUPS.forEach(function (g) { groups[g] = emptyGroup(); });
    return {
      id: uid(),
      createdAt: Date.now(),
      startedAt: opts.retro ? null : Date.now(),
      sessionDate: opts.retro ? opts.sessionDate : null,
      finishedAt: null,
      groups: groups,
      cardio: emptyCardio(),
      totalGeral: 0
    };
  }

  function freshData() {
    return { sessions: [] };
  }

  function loadData() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return freshData();
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.sessions)) return freshData();
      return data;
    } catch (e) {
      console.error('Falha ao carregar dados', e);
      return freshData();
    }
  }

  function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function recalcSession(session) {
    var total = 0;
    WEIGHT_GROUPS.forEach(function (g) {
      var grp = session.groups[g];
      grp.sets.forEach(function (s) { s.subtotal = s.kg * s.reps; });
      grp.total = grp.sets.reduce(function (s, x) { return s + x.subtotal; }, 0);
      total += grp.total;
    });
    session.cardio.totalMinutes = session.cardio.entries.reduce(function (s, x) { return s + x.minutes; }, 0);
    session.totalGeral = total;
  }

  function getActiveSession(data) {
    for (var i = 0; i < data.sessions.length; i++) {
      if (data.sessions[i].finishedAt === null) return data.sessions[i];
    }
    return null;
  }

  function getEditableSessionId(data) {
    if (getActiveSession(data)) return null;
    var finalized = data.sessions.filter(function (s) { return s.finishedAt !== null; });
    if (!finalized.length) return null;
    finalized.sort(function (a, b) { return b.createdAt - a.createdAt; });
    return finalized[0].id;
  }

  function finalizeActiveSession(data) {
    var active = getActiveSession(data);
    if (!active) return;
    active.finishedAt = active.sessionDate ? parseDateOnly(active.sessionDate).getTime() : Date.now();
    recalcSession(active);
    saveData(data);
  }

  function addWeightSet(data, group, kg, reps) {
    var active = getActiveSession(data);
    if (!active) return;
    active.groups[group].sets.push({ kg: kg, reps: reps, subtotal: kg * reps, at: Date.now() });
    recalcSession(active);
    saveData(data);
  }

  function addCardioEntry(data, minutes) {
    var active = getActiveSession(data);
    if (!active) return;
    active.cardio.entries.push({ minutes: minutes, at: Date.now() });
    recalcSession(active);
    saveData(data);
  }

  function editWeightSet(data, sessionId, group, index, kg, reps) {
    var s = data.sessions.find(function (x) { return x.id === sessionId; });
    if (!s) return;
    var set = s.groups[group].sets[index];
    if (!set) return;
    set.kg = kg; set.reps = reps;
    recalcSession(s);
    saveData(data);
  }

  function editCardioEntryValue(data, sessionId, index, minutes) {
    var s = data.sessions.find(function (x) { return x.id === sessionId; });
    if (!s) return;
    var entry = s.cardio.entries[index];
    if (!entry) return;
    entry.minutes = minutes;
    recalcSession(s);
    saveData(data);
  }

  function getPrefillWeight(data, group) {
    var active = getActiveSession(data);
    if (active) {
      var sets = active.groups[group].sets;
      if (sets.length) return { kg: sets[sets.length - 1].kg, reps: sets[sets.length - 1].reps };
    }
    var activeId = active ? active.id : null;
    var finalized = data.sessions
      .filter(function (s) { return s.finishedAt !== null && s.id !== activeId; })
      .sort(function (a, b) { return b.finishedAt - a.finishedAt; });
    for (var i = 0; i < finalized.length; i++) {
      var gs = finalized[i].groups[group].sets;
      if (gs.length) return { kg: gs[gs.length - 1].kg, reps: gs[gs.length - 1].reps };
    }
    return { kg: '', reps: '' };
  }

  function getPrefillCardio(data) {
    var active = getActiveSession(data);
    if (active && active.cardio.entries.length) {
      return { minutes: active.cardio.entries[active.cardio.entries.length - 1].minutes };
    }
    var activeId = active ? active.id : null;
    var finalized = data.sessions
      .filter(function (s) { return s.finishedAt !== null && s.id !== activeId; })
      .sort(function (a, b) { return b.finishedAt - a.finishedAt; });
    for (var i = 0; i < finalized.length; i++) {
      var entries = finalized[i].cardio.entries;
      if (entries.length) return { minutes: entries[entries.length - 1].minutes };
    }
    return { minutes: '' };
  }

  function getLastFinalizedTotalForGroup(data, group) {
    var active = getActiveSession(data);
    var activeId = active ? active.id : null;
    var finalized = data.sessions
      .filter(function (s) { return s.finishedAt !== null && s.id !== activeId; })
      .sort(function (a, b) { return b.finishedAt - a.finishedAt; });
    for (var i = 0; i < finalized.length; i++) {
      if (group === 'cardio') {
        if (finalized[i].cardio.entries.length) return finalized[i].cardio.totalMinutes;
      } else {
        if (finalized[i].groups[group].sets.length) return finalized[i].groups[group].total;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // Calendar helpers
  // ---------------------------------------------------------------------
  function computeAnchor(data) {
    var finalized = data.sessions.filter(function (s) { return s.finishedAt !== null; });
    if (!finalized.length) return startOfWeekLocal(new Date());
    var minTs = finalized.reduce(function (m, s) { return Math.min(m, s.finishedAt); }, Infinity);
    return startOfWeekLocal(new Date(minTs));
  }

  function periodIndexFor(ts, anchor, mode) {
    var days = Math.floor((startOfDayLocal(new Date(ts)) - anchor) / 86400000);
    return Math.floor(days / PERIOD_DAYS[mode]);
  }

  function periodRange(index, anchor, mode) {
    var start = addDays(anchor, index * PERIOD_DAYS[mode]);
    var end = addDays(start, PERIOD_DAYS[mode] - 1);
    return { start: start, end: end };
  }

  function sessionsInPeriod(data, index, anchor, mode) {
    var range = periodRange(index, anchor, mode);
    var endExclusive = addDays(range.end, 1).getTime();
    return data.sessions.filter(function (s) {
      return s.finishedAt !== null && s.finishedAt >= range.start.getTime() && s.finishedAt < endExclusive;
    });
  }

  // ---------------------------------------------------------------------
  // UI state (transient)
  // ---------------------------------------------------------------------
  var ui = {
    view: 'home',
    currentGroup: null,
    showRetroPicker: false,
    editingKey: null, // "sessionId:group" currently in correction mode
    detailGroup: 'peito',
    detailMode: 'week',
    detailIndex: null,
    detailExpanded: {},
    chartMode: 'week',
    chartExpanded: false,
    chartSelected: {}
  };

  var restTimerInterval = null;
  var toastTimeout = null;

  // ---------------------------------------------------------------------
  // Hold-to-confirm gesture
  // ---------------------------------------------------------------------
  function bindHold(el, duration, onComplete) {
    if (!el) return;
    var fill = el.querySelector('.hold-fill');
    var raf = null, startTime = null, active = false;

    function step(ts) {
      if (startTime === null) startTime = ts;
      var elapsed = ts - startTime;
      var pct = Math.min(100, (elapsed / duration) * 100);
      if (fill) fill.style.width = pct + '%';
      if (elapsed >= duration) {
        active = false;
        el.classList.remove('holding');
        if (fill) fill.style.width = '0%';
        onComplete();
        return;
      }
      if (active) raf = requestAnimationFrame(step);
    }

    function start(e) {
      e.preventDefault();
      active = true;
      startTime = null;
      el.classList.add('holding');
      raf = requestAnimationFrame(step);
    }

    function cancel() {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      el.classList.remove('holding');
      if (fill) fill.style.width = '0%';
      startTime = null;
    }

    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointerleave', cancel);
    el.addEventListener('pointercancel', cancel);
  }

  // ---------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------
  function showToast(msg) {
    var existing = document.querySelector('.toast');
    if (existing) existing.remove();
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(function () { el.remove(); }, 2600);
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function render() {
    var data = loadData();
    var root = document.getElementById('app');
    if (restTimerInterval) { clearInterval(restTimerInterval); restTimerInterval = null; }

    var html = '';
    switch (ui.view) {
      case 'home': html = renderHome(data); break;
      case 'group': html = renderGroup(data); break;
      case 'start': html = renderStart(data); break;
      case 'chart': html = renderChart(data); break;
      case 'detail': html = renderDetail(data); break;
      case 'settings': html = renderSettings(data); break;
      default: html = renderHome(data);
    }
    root.innerHTML = html;
    afterRender(data);
  }

  function renderHome(data) {
    var active = getActiveSession(data);
    var out = '<div class="topbar"><h1>PLACAR DE FERRO</h1>' +
      '<button class="icon-btn" data-action="go-settings" title="Ajustes">&#9881;</button></div>';

    if (!active) {
      out += '<div class="view-home">';
      out += '<button class="tile" data-action="go-chart"><span class="tile-icon">&#9650;</span> Gráfico</button>';
      out += '<button class="tile" data-action="go-detail"><span class="tile-icon">&#8801;</span> Detalhar</button>';
      out += '<div class="spacer"></div>';
      out += '<button class="btn-primary" data-action="go-start">Começar</button>';
      out += '</div>';
      return out;
    }

    out += '<div class="view-home active-session">';
    out += '<div class="session-summary">';
    out += '<div class="label">Total geral da sessão</div>';
    out += '<div class="num">' + fmtInt(active.totalGeral) + ' <small style="font-size:18px">kg</small></div>';
    if (active.cardio.totalMinutes > 0) {
      out += '<div class="cardio-line">Cardio: <span class="num">' + fmtInt(active.cardio.totalMinutes) + '</span> min</div>';
    }
    out += '</div>';

    out += '<div class="group-grid">';
    ALL_GROUPS.forEach(function (g) {
      var total = g === 'cardio' ? active.cardio.totalMinutes : active.groups[g].total;
      var hasEntries = g === 'cardio' ? active.cardio.entries.length > 0 : active.groups[g].sets.length > 0;
      var lastTotal = getLastFinalizedTotalForGroup(data, g);
      var green = hasEntries && lastTotal !== null && total > lastTotal;
      var unit = g === 'cardio' ? ' min' : ' kg';
      var fullRow = g === 'cardio' ? ' full-row' : '';
      out += '<button class="group-tile' + fullRow + '" data-action="open-group" data-group="' + g + '">' +
        '<div class="g-name">' + GROUP_LABELS[g] + '</div>' +
        '<div class="g-total num' + (green ? ' green' : '') + '">' + fmtInt(total) + unit + '</div>' +
        '</button>';
    });
    out += '</div>';

    out += '<div class="nav-row"><button data-action="go-chart">Gráfico</button><button data-action="go-detail">Detalhar</button></div>';
    out += '<div class="spacer"></div>';
    out += '<button class="btn-finalize hold-btn" id="finalizeBtn">Finalizar treino<small>segure 3 segundos para confirmar</small><div class="hold-fill"></div></button>';
    out += '</div>';
    return out;
  }

  function renderGroup(data) {
    var group = ui.currentGroup;
    var active = getActiveSession(data);
    if (!active) { ui.view = 'home'; return renderHome(data); }
    var isCardio = group === 'cardio';
    var editKey = active.id + ':' + group;
    var editing = ui.editingKey === editKey;

    var out = '<div class="view-group">';
    out += '<div class="topbar"><button class="icon-btn" data-action="go-home">&#8592;</button><h1>' + GROUP_LABELS[group] + '</h1><div style="width:36px"></div></div>';

    if (!editing) {
      if (isCardio) {
        var pre = getPrefillCardio(data);
        out += '<div class="field"><label>Minutos</label><input type="number" inputmode="decimal" id="inputMinutes" value="' + esc(pre.minutes) + '" min="0" step="1"></div>';
        out += '<button class="btn-somar" data-action="somar-cardio">Somar</button>';
      } else {
        var preW = getPrefillWeight(data, group);
        out += '<div class="form-row">';
        out += '<div class="field"><label>Kg</label><input type="number" inputmode="decimal" id="inputKg" value="' + esc(preW.kg) + '" min="0" step="0.5"></div>';
        out += '<div class="field"><label>Repetições</label><input type="number" inputmode="numeric" id="inputReps" value="' + esc(preW.reps) + '" min="0" step="1"></div>';
        out += '</div>';
        out += '<button class="btn-somar" data-action="somar-weight">Somar</button>';
      }
      out += '<div class="rest-timer">Descanso <span class="num" id="restTimer">00:00</span></div>';
    }

    var entries = isCardio ? active.cardio.entries : active.groups[group].sets;
    var total = isCardio ? active.cardio.totalMinutes : active.groups[group].total;
    var lastTotal = getLastFinalizedTotalForGroup(data, group);
    var green = entries.length > 0 && lastTotal !== null && total > lastTotal;
    var unit = isCardio ? ' min' : ' kg';

    out += '<div class="stat-card">' +
      '<div class="label">Série atual</div>' +
      '<span class="num">' + (entries.length + 1) + '</span>' +
      '</div>';

    out += '<div class="stat-card' + (editing ? ' editable' : '') + ' hold-btn" id="totalHold">' +
      '<div class="label">Total do grupo na sessão</div>' +
      '<span class="num' + (green ? ' green' : '') + '">' + fmtInt(total) + unit + '</span>' +
      (entries.length ? '<div class="hint">segure 3s para corrigir</div>' : '') +
      '<div class="hold-fill"></div>' +
      '</div>';

    out += '<div class="entries-list">';
    if (!entries.length) {
      out += '<div class="empty-hint">Nenhum lançamento ainda nesta sessão.</div>';
    } else {
      entries.forEach(function (entry, idx) {
        if (editing) {
          if (isCardio) {
            out += '<div class="entry-edit-row"><span class="x">Entrada ' + (idx + 1) + '</span>' +
              '<input type="number" data-edit-cardio-idx="' + idx + '" value="' + entry.minutes + '" min="0" step="1"> min</div>';
          } else {
            out += '<div class="entry-edit-row"><span class="x">Série ' + (idx + 1) + '</span>' +
              '<input type="number" data-edit-kg-idx="' + idx + '" value="' + entry.kg + '" min="0" step="0.5"> kg ×' +
              '<input type="number" data-edit-reps-idx="' + idx + '" value="' + entry.reps + '" min="0" step="1"> reps</div>';
          }
        } else {
          if (isCardio) {
            out += '<div class="entry-row"><span>Entrada ' + (idx + 1) + '</span><span class="entry-detail num">' + fmtInt(entry.minutes) + ' min</span></div>';
          } else {
            out += '<div class="entry-row"><span>Série ' + (idx + 1) + ' — ' + fmtInt(entry.kg) + 'kg × ' + entry.reps + ' reps</span><span class="entry-detail num">' + fmtInt(entry.subtotal) + 'kg</span></div>';
          }
        }
      });
    }
    out += '</div>';

    if (editing) {
      out += '<button class="edit-done-btn" data-action="exit-edit-mode">Concluir edição</button>';
    }

    out += '</div>';
    return out;
  }

  function renderStart(data) {
    var out = '<div class="view-start">';
    out += '<div class="topbar"><button class="icon-btn" data-action="go-home">&#8592;</button><h1>Começar</h1><div style="width:36px"></div></div>';
    out += '<button class="btn-primary" data-action="start-now">Começar treino agora</button>';
    if (!ui.showRetroPicker) {
      out += '<button class="btn-secondary" data-action="start-retro-open">Registrar treino de outro dia</button>';
    } else {
      var todayStr = new Date().toISOString().slice(0, 10);
      out += '<div class="retro-picker">';
      out += '<label style="font-size:12px;color:var(--bone-dim);text-transform:uppercase;letter-spacing:0.08em;">Data do treino</label>';
      out += '<input type="date" id="retroDate" max="' + todayStr + '" value="' + todayStr + '">';
      out += '<button class="btn-primary" data-action="start-retro-confirm">Confirmar data</button>';
      out += '</div>';
    }
    return out;
  }

  function renderDetail(data) {
    var anchor = computeAnchor(data);
    var mode = ui.detailMode;
    var currentIndex = periodIndexFor(Date.now(), anchor, mode);
    if (ui.detailIndex === null) ui.detailIndex = currentIndex;
    var index = clamp(ui.detailIndex, 0, currentIndex);
    ui.detailIndex = index;
    var range = periodRange(index, anchor, mode);
    var group = ui.detailGroup;
    var isCardio = group === 'cardio';

    var sessions = sessionsInPeriod(data, index, anchor, mode).sort(function (a, b) { return a.finishedAt - b.finishedAt; });
    var relevantSessions = sessions.filter(function (s) {
      return isCardio ? s.cardio.entries.length > 0 : s.groups[group].sets.length > 0;
    });
    var total = relevantSessions.reduce(function (sum, s) { return sum + (isCardio ? s.cardio.totalMinutes : s.groups[group].total); }, 0);
    var daysSet = {};
    relevantSessions.forEach(function (s) { daysSet[startOfDayLocal(new Date(s.finishedAt)).getTime()] = true; });
    var diasTreinados = Object.keys(daysSet).length;
    var mediaDiaria = diasTreinados ? total / diasTreinados : 0;
    var editableId = getEditableSessionId(data);
    var unit = isCardio ? 'min' : 'kg';

    var out = '<div class="view-detail">';
    out += '<div class="topbar"><button class="icon-btn" data-action="go-home">&#8592;</button><h1>Detalhar</h1><div style="width:36px"></div></div>';

    out += '<div class="tabs">';
    ALL_GROUPS.forEach(function (g) {
      out += '<button class="tab-btn' + (g === group ? ' active' : '') + '" data-action="detail-select-group" data-group="' + g + '">' + GROUP_LABELS[g] + '</button>';
    });
    out += '</div>';

    out += '<div class="tabs" style="margin-top:8px">';
    ['week', 'quinzena', 'mes'].forEach(function (m) {
      out += '<button class="tab-btn' + (m === mode ? ' active' : '') + '" data-action="detail-select-mode" data-mode="' + m + '">' + PERIOD_LABELS[m] + '</button>';
    });
    out += '</div>';

    out += '<div class="period-nav">' +
      '<button data-action="detail-prev"' + (index <= 0 ? ' disabled' : '') + '>&#8592;</button>' +
      '<span class="p-label">' + fmtDateShort(range.start) + ' – ' + fmtDateShort(range.end) + '</span>' +
      '<button data-action="detail-next"' + (index >= currentIndex ? ' disabled' : '') + '>&#8594;</button>' +
      '</div>';

    out += '<div class="detail-total">' +
      '<div class="label" style="font-size:12px;color:var(--bone-dim);text-transform:uppercase;letter-spacing:0.1em;">' + GROUP_LABELS[group] + '</div>' +
      '<div class="num">' + fmtInt(total) + ' ' + unit + '</div>' +
      '<div class="sub-stats">' +
      '<div class="s-item">Dias treinados<span class="num">' + diasTreinados + '</span></div>' +
      '<div class="s-item">Média diária<span class="num">' + fmtInt(mediaDiaria) + ' ' + unit + '</span></div>' +
      '</div></div>';

    if (!relevantSessions.length) {
      out += '<div class="empty-hint">Nenhum lançamento de ' + GROUP_LABELS[group] + ' neste período.</div>';
    } else {
      relevantSessions.forEach(function (s) {
        var sTotal = isCardio ? s.cardio.totalMinutes : s.groups[group].total;
        var expanded = !!ui.detailExpanded[s.id];
        var isEditable = s.id === editableId;
        out += '<div class="session-item">';
        out += '<button class="s-head" style="width:100%;text-align:left" data-action="detail-toggle-session" data-session="' + s.id + '">' +
          '<span>' + fmtDateFull(s.finishedAt) + (isEditable ? ' <span class="editable-badge">editável</span>' : '') + '</span>' +
          '<span class="num">' + fmtInt(sTotal) + ' ' + unit + '</span></button>';
        if (expanded) {
          out += '<div class="s-body">';
          var editKey = s.id + ':' + group;
          var editingThis = isEditable && ui.editingKey === editKey;
          var entries = isCardio ? s.cardio.entries : s.groups[group].sets;
          if (isEditable) {
            out += '<div class="hold-btn" id="totalHold" data-session="' + s.id + '" style="padding:10px 0;text-align:center;border:1px dashed var(--border);border-radius:8px;margin-bottom:6px"><span class="hint" style="color:var(--bone-dim);font-size:11px">segure aqui por 3s para corrigir os lançamentos</span><div class="hold-fill"></div></div>';
          }
          entries.forEach(function (entry, idx) {
            if (editingThis) {
              if (isCardio) {
                out += '<div class="entry-edit-row"><span class="x">Entrada ' + (idx + 1) + '</span>' +
                  '<input type="number" data-edit-cardio-idx="' + idx + '" data-edit-session="' + s.id + '" value="' + entry.minutes + '" min="0" step="1"> min</div>';
              } else {
                out += '<div class="entry-edit-row"><span class="x">Série ' + (idx + 1) + '</span>' +
                  '<input type="number" data-edit-kg-idx="' + idx + '" data-edit-session="' + s.id + '" value="' + entry.kg + '" min="0" step="0.5"> kg ×' +
                  '<input type="number" data-edit-reps-idx="' + idx + '" data-edit-session="' + s.id + '" value="' + entry.reps + '" min="0" step="1"> reps</div>';
              }
            } else {
              if (isCardio) {
                out += '<div class="entry-row"><span>Entrada ' + (idx + 1) + '</span><span class="entry-detail num">' + fmtInt(entry.minutes) + ' min</span></div>';
              } else {
                out += '<div class="entry-row"><span>Série ' + (idx + 1) + ' — ' + fmtInt(entry.kg) + 'kg × ' + entry.reps + ' reps</span><span class="entry-detail num">' + fmtInt(entry.subtotal) + 'kg</span></div>';
              }
            }
          });
          if (editingThis) {
            out += '<button class="edit-done-btn" style="margin-top:8px;width:100%" data-action="exit-edit-mode">Concluir edição</button>';
          }
          out += '</div>';
        }
        out += '</div>';
      });
    }
    out += '</div>';
    return out;
  }

  function renderChart(data) {
    var anchor = computeAnchor(data);
    var mode = ui.chartMode;
    var currentIndex = periodIndexFor(Date.now(), anchor, mode);
    var windowStart = ui.chartExpanded ? 0 : Math.max(0, currentIndex - 11);
    var indices = [];
    for (var i = windowStart; i <= currentIndex; i++) indices.push(i);

    var periods = indices.map(function (idx) {
      var range = periodRange(idx, anchor, mode);
      var sessions = sessionsInPeriod(data, idx, anchor, mode);
      var totalKg = sessions.reduce(function (s, x) { return s + x.totalGeral; }, 0);
      var totalCardio = sessions.reduce(function (s, x) { return s + x.cardio.totalMinutes; }, 0);
      var daysSet = {};
      sessions.forEach(function (s) { daysSet[startOfDayLocal(new Date(s.finishedAt)).getTime()] = true; });
      var dias = Object.keys(daysSet).length;
      return { idx: idx, range: range, totalKg: totalKg, totalCardio: totalCardio, dias: dias };
    });

    var maxKg = Math.max(1, Math.max.apply(null, periods.map(function (p) { return p.totalKg; })));
    var maxCardio = Math.max(1, Math.max.apply(null, periods.map(function (p) { return p.totalCardio; })));

    var out = '<div class="view-chart">';
    out += '<div class="topbar"><button class="icon-btn" data-action="go-home">&#8592;</button><h1>Gráfico</h1><div style="width:36px"></div></div>';
    out += '<div class="tabs">';
    ['week', 'quinzena', 'mes'].forEach(function (m) {
      out += '<button class="tab-btn' + (m === mode ? ' active' : '') + '" data-action="chart-select-mode" data-mode="' + m + '">' + PERIOD_LABELS[m] + '</button>';
    });
    out += '</div>';

    out += '<div class="chart-wrap"><div class="chart-bars">';
    var selectedIdx = ui.chartSelected[mode];
    periods.forEach(function (p) {
      var h = Math.max(3, Math.round((p.totalKg / maxKg) * 190));
      var sel = selectedIdx === p.idx;
      out += '<button class="bar-col' + (sel ? ' selected' : '') + '" data-action="chart-select-bar" data-idx="' + p.idx + '">' +
        '<div class="bar-track"><div class="bar" style="height:' + h + 'px"></div></div>' +
        '<div class="bar-label">' + fmtDateShort(p.range.start) + '</div>' +
        '</button>';
    });
    out += '</div></div>';

    out += '<div class="expand-toggle" data-action="chart-toggle-expand">' + (ui.chartExpanded ? 'Ver últimos 12 períodos' : 'Ver histórico completo') + '</div>';

    if (selectedIdx !== undefined && selectedIdx !== null) {
      var sel2 = periods.find(function (p) { return p.idx === selectedIdx; });
      if (sel2) {
        var media = sel2.dias ? sel2.totalKg / sel2.dias : 0;
        out += '<div class="chart-detail-panel">' +
          '<div><div class="num">' + sel2.dias + '</div><div class="label">Dias treinados</div></div>' +
          '<div><div class="num">' + fmtInt(media) + ' kg</div><div class="label">Média diária</div></div>' +
          '</div>';
      }
    }

    out += '<div class="cardio-track"><div class="track-title">Cardio (minutos)</div><div class="chart-wrap"><div class="cardio-bars">';
    periods.forEach(function (p) {
      var h = Math.max(2, Math.round((p.totalCardio / maxCardio) * 50));
      out += '<div class="bar-col"><div class="bar-track" style="height:60px"><div class="bar" style="height:' + h + 'px"></div></div>' +
        '<div class="bar-label">' + fmtInt(p.totalCardio) + '</div></div>';
    });
    out += '</div></div></div>';

    out += '</div>';
    return out;
  }

  function renderSettings(data) {
    var out = '<div class="view-settings">';
    out += '<div class="topbar"><button class="icon-btn" data-action="go-home">&#8592;</button><h1>Ajustes</h1><div style="width:36px"></div></div>';
    out += '<div class="settings-desc">Seus dados ficam salvos apenas neste aparelho. Use o backup para levá-los com você ou protegê-los contra a perda do celular.</div>';
    out += '<button class="btn-primary" data-action="export-backup">Exportar backup</button>';
    out += '<button class="btn-secondary" data-action="import-backup-pick">Importar backup</button>';
    out += '<div class="settings-desc" style="margin-top:14px">Sessões registradas: ' + data.sessions.filter(function (s) { return s.finishedAt !== null; }).length + '</div>';
    return out;
  }

  // ---------------------------------------------------------------------
  // Rest timer (per group screen)
  // ---------------------------------------------------------------------
  function startRestTimer(data) {
    var active = getActiveSession(data);
    if (!active) return;
    var group = ui.currentGroup;
    var isCardio = group === 'cardio';
    var entries = isCardio ? active.cardio.entries : active.groups[group].sets;
    var lastAt = entries.length ? entries[entries.length - 1].at : (active.startedAt || active.createdAt);
    var el = document.getElementById('restTimer');
    if (!el) return;
    function tick() {
      var el2 = document.getElementById('restTimer');
      if (!el2) return;
      var elapsed = Math.max(0, Date.now() - lastAt);
      var totalSec = Math.floor(elapsed / 1000);
      var m = Math.floor(totalSec / 60);
      var s = totalSec % 60;
      el2.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    tick();
    restTimerInterval = setInterval(tick, 1000);
  }

  // ---------------------------------------------------------------------
  // Backup export / import
  // ---------------------------------------------------------------------
  function exportBackup() {
    var data = loadData();
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    var stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    a.href = url;
    a.download = 'placar-de-ferro-backup-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    showToast('Backup exportado.');
  }

  function importBackupFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.sessions)) throw new Error('formato inválido');
        showConfirmModal(
          'Importar backup',
          'Isso substituirá todos os dados atuais neste aparelho por este backup (' + parsed.sessions.length + ' sessões). Deseja continuar?',
          function () {
            saveData(parsed);
            showToast('Backup importado.');
            ui.view = 'home';
            render();
          }
        );
      } catch (e) {
        showToast('Arquivo inválido. Selecione um backup exportado pelo Placar de Ferro.');
      }
    };
    reader.readAsText(file);
  }

  function showConfirmModal(title, msg, onConfirm) {
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = '<div class="modal-box"><h2>' + esc(title) + '</h2><p>' + esc(msg) + '</p>' +
      '<div class="modal-actions"><button class="cancel">Cancelar</button><button class="confirm">Confirmar</button></div></div>';
    document.body.appendChild(backdrop);
    backdrop.querySelector('.cancel').addEventListener('click', function () { backdrop.remove(); });
    backdrop.querySelector('.confirm').addEventListener('click', function () { backdrop.remove(); onConfirm(); });
  }

  // ---------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------
  function afterRender(data) {
    var root = document.getElementById('app');

    root.querySelectorAll('[data-action]').forEach(function (el) {
      var action = el.dataset.action;
      if (action === 'somar-weight' || action === 'somar-cardio' || action === 'export-backup') return; // click handled below
    });

    root.addEventListener('click', onRootClick, { once: false });

    var finalizeBtn = document.getElementById('finalizeBtn');
    if (finalizeBtn) {
      bindHold(finalizeBtn, 3000, function () {
        var d = loadData();
        finalizeActiveSession(d);
        ui.view = 'home';
        showToast('Treino finalizado.');
        render();
      });
    }

    var totalHold = document.getElementById('totalHold');
    if (totalHold && ui.view === 'group') {
      var active = getActiveSession(data);
      var group = ui.currentGroup;
      var entries = group === 'cardio' ? active.cardio.entries : active.groups[group].sets;
      if (entries.length) {
        bindHold(totalHold, 3000, function () {
          ui.editingKey = active.id + ':' + group;
          render();
        });
      }
    }

    if (ui.view === 'detail') {
      root.querySelectorAll('.session-item .hold-btn').forEach(function (elh) {
        var sessionId = elh.dataset.session;
        bindHold(elh, 3000, function () {
          ui.editingKey = sessionId + ':' + ui.detailGroup;
          render();
        });
      });
    }

    if (ui.view === 'group') startRestTimer(data);
  }

  function onRootClick(e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.dataset.action;
    var data = loadData();

    switch (action) {
      case 'go-home': ui.view = 'home'; ui.editingKey = null; render(); break;
      case 'go-chart': ui.view = 'chart'; render(); break;
      case 'go-detail': ui.view = 'detail'; render(); break;
      case 'go-start': ui.showRetroPicker = false; ui.view = 'start'; render(); break;
      case 'go-settings': ui.view = 'settings'; render(); break;

      case 'open-group':
        ui.currentGroup = el.dataset.group;
        ui.editingKey = null;
        ui.view = 'group';
        render();
        break;

      case 'start-now': {
        if (!getActiveSession(data)) {
          data.sessions.push(newSession({ retro: false }));
          saveData(data);
        }
        ui.view = 'home';
        render();
        break;
      }

      case 'start-retro-open':
        ui.showRetroPicker = true;
        render();
        break;

      case 'start-retro-confirm': {
        var dateInput = document.getElementById('retroDate');
        if (!dateInput || !dateInput.value) { showToast('Escolha uma data.'); return; }
        if (!getActiveSession(data)) {
          data.sessions.push(newSession({ retro: true, sessionDate: dateInput.value }));
          saveData(data);
        }
        ui.showRetroPicker = false;
        ui.view = 'home';
        render();
        break;
      }

      case 'somar-weight': {
        var kgInput = document.getElementById('inputKg');
        var repsInput = document.getElementById('inputReps');
        var kg = parseFloat(kgInput.value);
        var reps = parseInt(repsInput.value, 10);
        if (!(kg > 0) || !(reps > 0)) { showToast('Informe kg e repetições maiores que zero.'); return; }
        addWeightSet(data, ui.currentGroup, kg, reps);
        render();
        break;
      }

      case 'somar-cardio': {
        var minInput = document.getElementById('inputMinutes');
        var minutes = parseFloat(minInput.value);
        if (!(minutes > 0)) { showToast('Informe minutos maiores que zero.'); return; }
        addCardioEntry(data, minutes);
        render();
        break;
      }

      case 'exit-edit-mode': {
        var editKey = ui.editingKey;
        if (editKey) {
          var parts = editKey.split(':');
          var sessionId = parts[0], group = parts[1];
          applyEdits(data, sessionId, group);
        }
        ui.editingKey = null;
        render();
        break;
      }

      case 'detail-select-group': ui.detailGroup = el.dataset.group; ui.editingKey = null; render(); break;
      case 'detail-select-mode': ui.detailMode = el.dataset.mode; ui.detailIndex = null; render(); break;
      case 'detail-prev': ui.detailIndex = (ui.detailIndex || 0) - 1; render(); break;
      case 'detail-next': ui.detailIndex = (ui.detailIndex || 0) + 1; render(); break;
      case 'detail-toggle-session': {
        var sid = el.dataset.session;
        ui.detailExpanded[sid] = !ui.detailExpanded[sid];
        render();
        break;
      }

      case 'chart-select-mode': ui.chartMode = el.dataset.mode; render(); break;
      case 'chart-toggle-expand': ui.chartExpanded = !ui.chartExpanded; render(); break;
      case 'chart-select-bar': {
        var idx = parseInt(el.dataset.idx, 10);
        ui.chartSelected[ui.chartMode] = ui.chartSelected[ui.chartMode] === idx ? null : idx;
        render();
        break;
      }

      case 'export-backup': exportBackup(); break;
      case 'import-backup-pick': document.getElementById('importFileInput').click(); break;
    }
  }

  function applyEdits(data, sessionId, group) {
    var root = document.getElementById('app');
    var changed = false;
    if (group === 'cardio') {
      root.querySelectorAll('[data-edit-cardio-idx]').forEach(function (inp) {
        var idx = parseInt(inp.dataset.editCardioIdx, 10);
        var minutes = parseFloat(inp.value);
        if (minutes > 0) { editCardioEntryValue(data, sessionId, idx, minutes); changed = true; }
      });
    } else {
      var kgInputs = {};
      root.querySelectorAll('[data-edit-kg-idx]').forEach(function (inp) {
        kgInputs[inp.dataset.editKgIdx] = parseFloat(inp.value);
      });
      root.querySelectorAll('[data-edit-reps-idx]').forEach(function (inp) {
        var idx = inp.dataset.editRepsIdx;
        var reps = parseInt(inp.value, 10);
        var kg = kgInputs[idx];
        if (kg > 0 && reps > 0) { editWeightSet(data, sessionId, group, parseInt(idx, 10), kg, reps); changed = true; }
      });
    }
    if (changed) showToast('Lançamento corrigido.');
  }

  // ---------------------------------------------------------------------
  // Import file input wiring (global, outside #app)
  // ---------------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', function () {
    var input = document.getElementById('importFileInput');
    if (input) {
      input.addEventListener('change', function () {
        if (input.files && input.files[0]) importBackupFile(input.files[0]);
        input.value = '';
      });
    }
    render();
  });
})();
