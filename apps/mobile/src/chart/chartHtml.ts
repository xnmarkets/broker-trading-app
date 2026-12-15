import { colors } from '@/theme';
import { LWC_SOURCE } from './lwc.generated';

/**
 * The chart page rendered inside the WebView: TradingView Lightweight Charts plus our indicator math.
 * The app drives it with `window.__recv(msg)`; it replies through `ReactNativeWebView.postMessage`.
 */
const CHART_SCRIPT = String.raw`
(function () {
  var LW = window.LightweightCharts;
  var C = ${JSON.stringify({
    bg: colors.bg,
    grid: 'rgba(255,255,255,0.035)',
    text: colors.textMute,
    textDim: colors.textDim,
    up: colors.up,
    down: colors.down,
    accent: colors.accent,
    warn: colors.warn,
    info: colors.info,
    border: colors.border,
    crosshair: 'rgba(162,171,185,0.45)',
    label: colors.surface3,
  })};
  var chart, candleSeries, markersApi;
  var candles = [];
  var digits = 5;
  // Candles arrive on the market (raw) bid; the Bid line is the account's marked-up price.
  // Bars are drawn moved by the account's bid minus the market bid, so the forming bar closes on the Bid line.
  var shift = 0;
  var tfLabel = '';
  var symbolLabel = '';
  var loadingMore = false;
  var exhausted = false;
  var ind = { sma: { on: false, period: 20 }, ema: { on: false, period: 50 }, bb: { on: false, period: 20, mult: 2 }, rsi: { on: false, period: 14 } };
  var S = {}; // indicator series
  var priceLines = [];
  var lastLines = null;
  var legend = document.getElementById('legend');
  var ohlcEl = document.getElementById('ohlc');
  var indEl = document.getElementById('ind');

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function post(m) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  function num(v) { return typeof v === 'number' ? v : parseFloat(v); }
  function fmt(v) { return v == null || isNaN(v) ? '—' : Number(v).toFixed(digits); }
  function px(v) { return shift ? Number((num(v) + shift).toFixed(digits)) : num(v); }
  function bar(c) { return { time: c.time, open: px(c.open), high: px(c.high), low: px(c.low), close: px(c.close) }; }

  function init(o) {
    digits = o.digits; tfLabel = o.tf; symbolLabel = o.symbol;
    if (chart) { chart.remove(); S = {}; priceLines = []; markersApi = null; }
    editLine = null;
    chart = LW.createChart(document.getElementById('chart'), {
      autoSize: true,
      layout: {
        background: { type: 'solid', color: C.bg },
        textColor: C.text,
        fontSize: 10,
        fontFamily: '-apple-system, Roboto, "Segoe UI", sans-serif',
        attributionLogo: true,
        panes: { separatorColor: C.border, separatorHoverColor: 'rgba(138,123,255,0.25)', enableResize: false },
      },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.08 }, minimumWidth: 58, autoScale: true },
      timeScale: {
        borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 8, barSpacing: 7,
        minBarSpacing: 3, maxBarSpacing: 80, fixLeftEdge: false, fixRightEdge: false, lockVisibleTimeRangeOnResize: true,
        tickMarkFormatter: function (t, type) {
          var d = new Date(t * 1000);
          if (type === 0) return String(d.getFullYear());
          if (type === 1) return MONTHS[d.getMonth()];
          if (type === 2) return d.getDate() + ' ' + MONTHS[d.getMonth()];
          return pad(d.getHours()) + ':' + pad(d.getMinutes());
        },
      },
      localization: {
        timeFormatter: function (t) {
          var d = new Date(t * 1000);
          return d.getDate() + ' ' + MONTHS[d.getMonth()] + " '" + String(d.getFullYear()).slice(2) + '  ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        },
      },
      crosshair: {
        mode: 0,
        vertLine: { color: C.crosshair, width: 1, style: 3, labelBackgroundColor: C.label },
        horzLine: { color: C.crosshair, width: 1, style: 3, labelBackgroundColor: C.label },
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
      },
      kineticScroll: { touch: true, mouse: false },
    });
    candleSeries = chart.addSeries(LW.CandlestickSeries, {
      upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down,
      priceFormat: { type: 'price', precision: digits, minMove: Math.pow(10, -digits) },
      lastValueVisible: false, priceLineVisible: false,
    });
    markersApi = LW.createSeriesMarkers(candleSeries, []);
    chart.subscribeClick(onChartClick);
    chart.subscribeCrosshairMove(function (p) {
      var c = p && p.time !== undefined ? p.seriesData.get(candleSeries) : null;
      renderLegend(c || (candles.length ? bar(candles[candles.length - 1]) : null), p && p.time !== undefined ? p.time : null);
    });
    chart.timeScale().subscribeVisibleLogicalRangeChange(function (r) {
      if (!r || candles.length === 0) return;
      // Cap the empty space right of the newest bar, so a swipe or zoom can't push the candles away.
      var maxEmpty = Math.max(8, (r.to - r.from) * MAX_EMPTY);
      if (r.to - (candles.length - 1) > maxEmpty + 1) { chart.timeScale().scrollToPosition(maxEmpty, false); return; }
      if (loadingMore || exhausted) return;
      if (r.from < 20) { loadingMore = true; post({ type: 'needMore', before: candles[0].time }); }
    });
    bindGestures();
    priceUnlocked = false; unlockedByTouch = false;
    loadingMore = false; exhausted = false;
    candles = []; liveBar = null;
    renderLegend(null, null);
  }

  /** Double-tap anywhere on the chart: back to auto price scale and the live edge, like the other apps. */
  var tapBound = false, lastTap = 0;
  function resetView() {
    if (!chart) return;
    priceUnlocked = false;
    chart.priceScale('right').applyOptions({ autoScale: true });
    chart.timeScale().applyOptions({ barSpacing: 7, rightOffset: 8 });
    chart.timeScale().scrollToRealTime();
  }
  /**
   * Free movement in every direction. The chart pans vertically only while the price scale isn't
   * auto-scaling — the library ignores a vertical drag otherwise — so the scale is unlocked the
   * moment a finger lands, before the library sees the same touch, and the drag then carries price
   * and time together. A tap, a pinch or a sideways swipe re-locks it, so only a drag with real
   * vertical movement gives up auto-scale, and nothing jumps: the range it unlocks at is the one
   * that was on screen.
   */
  var priceUnlocked = false, unlockedByTouch = false, dragged = false, startX = 0, startY = 0;
  var DRAG_SLOP = 10;
  /** Largest share of the chart's width that may be empty to the right of the newest bar. */
  var MAX_EMPTY = 0.35;
  function relock() {
    if (!unlockedByTouch || !chart) return;
    unlockedByTouch = false;
    priceUnlocked = false;
    chart.priceScale('right').applyOptions({ autoScale: true });
  }
  function bindGestures() {
    if (tapBound) return;
    tapBound = true;
    var el = document.getElementById('chart');

    el.addEventListener('touchstart', function (e) {
      if (!chart || !e.touches) return;
      // A second finger makes it a pinch: that zooms time only, so the price scale goes back to auto.
      if (e.touches.length !== 1) { dragged = true; relock(); return; }
      startX = e.touches[0].clientX; startY = e.touches[0].clientY;
      dragged = false;
      unlockedByTouch = !priceUnlocked;
      if (unlockedByTouch) chart.priceScale('right').applyOptions({ autoScale: false });
    }, { passive: true, capture: true });

    el.addEventListener('touchmove', function (e) {
      if (dragged) return;
      if (!e.touches || e.touches.length !== 1) return;
      var dx = Math.abs(e.touches[0].clientX - startX), dy = Math.abs(e.touches[0].clientY - startY);
      if (dx <= DRAG_SLOP && dy <= DRAG_SLOP) return;
      dragged = true;
      if (dx > dy * 2) relock(); else priceUnlocked = true;
    }, { passive: true, capture: true });

    el.addEventListener('touchend', function (e) {
      if (e.touches && e.touches.length) return;
      if (!dragged) relock();
      unlockedByTouch = false;
      var now = Date.now();
      if (!dragged && now - lastTap < 300) { lastTap = 0; resetView(); } else lastTap = now;
    }, { passive: true, capture: true });

    // Desktop / dev: dragging with the mouse unlocks the price scale the same way.
    el.addEventListener('mousedown', function () {
      if (chart && !priceUnlocked) { priceUnlocked = true; chart.priceScale('right').applyOptions({ autoScale: false }); }
    }, { capture: true });
    el.addEventListener('dblclick', resetView);
  }

  function renderLegend(c, time) {
    var head = '<span class="sym">' + symbolLabel + '</span><span class="tf">' + tfLabel + '</span>';
    if (!c) { ohlcEl.innerHTML = head; indEl.innerHTML = ''; return; }
    var up = c.close >= c.open;
    var col = up ? C.up : C.down;
    var ch = c.open ? ((c.close - c.open) / c.open) * 100 : 0;
    ohlcEl.innerHTML = head +
      '<span style="color:' + col + '"><i>O</i>' + fmt(c.open) + '</span>' +
      '<span style="color:' + col + '"><i>H</i>' + fmt(c.high) + '</span>' +
      '<span style="color:' + col + '"><i>L</i>' + fmt(c.low) + '</span>' +
      '<span style="color:' + col + '"><i>C</i>' + fmt(c.close) + '</span>' +
      '<span style="color:' + col + '">' + (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%</span>';
    var parts = [];
    function valAt(series, color, label) {
      if (!series) return;
      var data = series.data();
      var d = time != null ? data.find(function (x) { return x.time === time; }) : data[data.length - 1];
      parts.push('<span style="color:' + color + '">' + label + ' ' + (d && d.value != null ? (label.indexOf('RSI') === 0 ? d.value.toFixed(1) : fmt(d.value)) : '—') + '</span>');
    }
    if (ind.sma.on) valAt(S.sma, C.info, 'SMA ' + ind.sma.period);
    if (ind.ema.on) valAt(S.ema, C.warn, 'EMA ' + ind.ema.period);
    if (ind.bb.on) valAt(S.bbMid, C.accent, 'BB ' + ind.bb.period);
    if (ind.rsi.on) valAt(S.rsi, '#C084FC', 'RSI ' + ind.rsi.period);
    indEl.innerHTML = parts.join('');
  }

  // ---------- indicators ----------
  function closes() { return candles.map(function (c) { return px(c.close); }); }
  function sma(v, p) { var o = [], s = 0; for (var i = 0; i < v.length; i++) { s += v[i]; if (i >= p) s -= v[i - p]; o.push(i >= p - 1 ? s / p : null); } return o; }
  function ema(v, p) { var o = [], k = 2 / (p + 1), e = null, s = 0; for (var i = 0; i < v.length; i++) { if (i < p) { s += v[i]; if (i === p - 1) e = s / p; o.push(i === p - 1 ? e : null); } else { e = v[i] * k + e * (1 - k); o.push(e); } } return o; }
  function stdev(v, p, m) { var o = []; for (var i = 0; i < v.length; i++) { if (m[i] == null) { o.push(null); continue; } var s = 0; for (var j = i - p + 1; j <= i; j++) s += (v[j] - m[i]) * (v[j] - m[i]); o.push(Math.sqrt(s / p)); } return o; }
  function rsi(v, p) { if (!v.length) return []; var o = [null], g = 0, l = 0; for (var i = 1; i < v.length; i++) { var d = v[i] - v[i - 1], up = d > 0 ? d : 0, dn = d < 0 ? -d : 0; if (i <= p) { g += up; l += dn; if (i === p) { g /= p; l /= p; o.push(l === 0 ? 100 : 100 - 100 / (1 + g / l)); } else o.push(null); } else { g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p; o.push(l === 0 ? 100 : 100 - 100 / (1 + g / l)); } } return o; }
  function toLine(vals) { var o = []; for (var i = 0; i < vals.length && i < candles.length; i++) o.push(vals[i] == null ? { time: candles[i].time } : { time: candles[i].time, value: vals[i] }); return o; }
  function line(color, width, pane, style) {
    return chart.addSeries(LW.LineSeries, { color: color, lineWidth: width || 1.5, lineStyle: style || 0, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'price', precision: digits, minMove: Math.pow(10, -digits) } }, pane || 0);
  }
  function drop(key) { if (S[key]) { chart.removeSeries(S[key]); delete S[key]; } }

  function applyIndicators(onlyLast) {
    if (!chart) return;
    var v = closes();
    function set(key, vals) {
      if (!S[key]) return;
      if (onlyLast && vals.length) {
        var last = vals[vals.length - 1], t = candles[candles.length - 1].time;
        S[key].update(last == null ? { time: t } : { time: t, value: last });
      } else S[key].setData(toLine(vals));
    }
    if (ind.sma.on) { if (!S.sma) S.sma = line(C.info, 1.5); set('sma', sma(v, ind.sma.period)); } else drop('sma');
    if (ind.ema.on) { if (!S.ema) S.ema = line(C.warn, 1.5); set('ema', ema(v, ind.ema.period)); } else drop('ema');
    if (ind.bb.on) {
      if (!S.bbMid) { S.bbMid = line('rgba(138,123,255,0.9)', 1, 0, 2); S.bbUp = line('rgba(138,123,255,0.55)', 1); S.bbLo = line('rgba(138,123,255,0.55)', 1); }
      var m = sma(v, ind.bb.period), sd = stdev(v, ind.bb.period, m);
      set('bbMid', m);
      set('bbUp', m.map(function (x, i) { return x == null ? null : x + ind.bb.mult * sd[i]; }));
      set('bbLo', m.map(function (x, i) { return x == null ? null : x - ind.bb.mult * sd[i]; }));
    } else { drop('bbMid'); drop('bbUp'); drop('bbLo'); }
    if (ind.rsi.on) {
      if (!S.rsi) {
        S.rsi = chart.addSeries(LW.LineSeries, { color: '#C084FC', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, priceFormat: { type: 'price', precision: 1, minMove: 0.1 }, autoscaleInfoProvider: function () { return { priceRange: { minValue: 0, maxValue: 100 } }; } }, 1);
        S.rsi.createPriceLine({ price: 70, color: 'rgba(255,84,112,0.45)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
        S.rsi.createPriceLine({ price: 30, color: 'rgba(34,211,154,0.45)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
        var panes = chart.panes(); if (panes[1]) panes[1].setStretchFactor(0.28);
      }
      set('rsi', rsi(v, ind.rsi.period));
    } else if (S.rsi) { chart.removeSeries(S.rsi); delete S.rsi; if (chart.panes().length > 1) chart.removePane(1); }
  }

  // ---------- data ----------
  function setData(list, fit) {
    candles = list.slice();
    candleSeries.setData(candles.map(bar));
    applyIndicators(false);
    if (fit) { chart.timeScale().scrollToRealTime(); }
    renderLines(lastLines);
    renderLegend(candles.length ? bar(candles[candles.length - 1]) : null, null);
  }

  function prepend(older, isExhausted) {
    loadingMore = false;
    if (isExhausted) exhausted = true;
    var first = candles.length ? candles[0].time : Infinity;
    var add = older.filter(function (c) { return c.time < first; });
    if (!add.length) { if (!older.length) exhausted = true; return; }
    var ts = chart.timeScale();
    var r = ts.getVisibleLogicalRange();
    candles = add.concat(candles);
    candleSeries.setData(candles.map(bar));
    applyIndicators(false);
    if (r) ts.setVisibleLogicalRange({ from: r.from + add.length, to: r.to + add.length });
    renderLines(lastLines);
  }

  var liveBar = null;

  /** Replace the data set while keeping the user's view: older pages shift the range, new bars follow the edge. */
  function sync(list, fit) {
    if (!list.length) return;
    if (!candles.length || fit) { setData(list, true); if (liveBar) update(liveBar); return; }
    var ts = chart.timeScale();
    var range = ts.getVisibleLogicalRange();
    var atEdge = range ? range.to >= candles.length - 3 : true;
    var added = 0;
    while (added < list.length && list[added].time < candles[0].time) added++;
    candles = list.slice();
    candleSeries.setData(candles.map(bar));
    applyIndicators(false);
    if (range) ts.setVisibleLogicalRange({ from: range.from + added, to: range.to + added });
    if (atEdge) ts.scrollToRealTime();
    if (liveBar) update(liveBar);
    loadingMore = false;
    renderLines(lastLines);
  }

  function setShift(v) {
    v = num(v) || 0;
    if (v === shift) return;
    shift = v;
    if (!candles.length) return;
    candleSeries.setData(candles.map(bar));
    applyIndicators(false);
    renderLegend(bar(candles[candles.length - 1]), null);
  }

  function update(c) {
    liveBar = c;
    if (!candles.length) return;
    var last = candles[candles.length - 1];
    if (c.time < last.time) return;
    if (c.time === last.time) candles[candles.length - 1] = c; else candles.push(c);
    candleSeries.update(bar(c));
    applyIndicators(true);
    renderLegend(bar(c), null);
  }

  // ---------- price lines & markers ----------
  function renderLines(l) {
    lastLines = l;
    if (!candleSeries) return;
    priceLines.forEach(function (p) { candleSeries.removePriceLine(p); });
    priceLines = [];
    if (!l) return;
    function pl(price, color, title, style, axis) {
      if (price == null) return;
      priceLines.push(candleSeries.createPriceLine({ price: num(price), color: color, lineWidth: 1, lineStyle: style, axisLabelVisible: axis !== false, title: title }));
    }
    pl(l.bid, C.down, '', 0);
    var markers = [];
    (l.positions || []).forEach(function (p) {
      var buy = p.side === 'buy';
      pl(p.openPrice, buy ? C.up : C.down, (buy ? 'BUY ' : 'SELL ') + p.lots, 2);
      var editing = edit && edit.id === p.id;
      if (p.sl && !(editing && edit.kind === 'sl')) pl(p.sl, C.down, 'SL', 1);
      if (p.tp && !(editing && edit.kind === 'tp')) pl(p.tp, C.up, 'TP', 1);
      var t = Math.floor(p.openedAt / 1000), time = null;
      for (var i = candles.length - 1; i >= 0; i--) { if (candles[i].time <= t) { time = candles[i].time; break; } }
      if (time != null) markers.push({ time: time, position: buy ? 'belowBar' : 'aboveBar', color: buy ? C.up : C.down, shape: buy ? 'arrowUp' : 'arrowDown', text: (buy ? 'B ' : 'S ') + p.lots });
    });
    (l.orders || []).forEach(function (o) { pl(o.price, C.accent, o.label, 3); });
    markers.sort(function (a, b) { return a.time - b.time; });
    if (markersApi) markersApi.setMarkers(markers);
    drawEdit();
  }

  // ---------- dragging a stop loss / take profit line ----------
  // The app sends { type: 'edit', edit } to put one position's SL or TP line in drag mode, or
  // edit: null to leave it. The P/L at a price is linear: usd = k * (price - open) - costs, so the
  // label updates on every frame without asking the app. The app hears the price on each move.
  var edit = null, editLine = null, grabbing = false, grabOffset = 0, lastSent = 0, rafOn = false;
  var handleEl = document.getElementById('handle');
  var handleText = document.getElementById('handleText');
  function roundPx(p) { return Number(Number(p).toFixed(digits)); }
  function editUsd(price) { return edit.k * (price - edit.open) - edit.costs; }
  function editLabel() {
    var usd = editUsd(edit.price);
    var pts = Math.round(Math.abs(edit.price - edit.open) / edit.point);
    return edit.kind.toUpperCase() + ', ' + (usd >= 0 ? '+' : '-') + Math.abs(usd).toFixed(2) + ' USD, ' + pts + ' points';
  }
  function chartTop() { return document.getElementById('chart').getBoundingClientRect().top; }
  /** Where a new line starts when the position has none: a short way into the money for TP, out of it for SL. */
  function defaultPrice() {
    var ref = candles.length ? px(candles[candles.length - 1].close) : edit.open;
    var y = candleSeries.priceToCoordinate(ref);
    var below = (edit.kind === 'sl') === (edit.side === 'buy');
    var p = y == null ? null : candleSeries.coordinateToPrice(y + (below ? 90 : -90));
    if (p == null) p = ref * (below ? 0.998 : 1.002);
    return roundPx(p);
  }
  function sendPrice(force) {
    var now = Date.now();
    if (!force && now - lastSent < 80) return;
    lastSent = now;
    post({ type: 'editPrice', price: edit.price.toFixed(digits) });
  }
  function placeHandle() {
    if (!edit || !candleSeries) { handleEl.style.display = 'none'; return; }
    var y = candleSeries.priceToCoordinate(edit.price);
    if (y == null) { handleEl.style.display = 'none'; return; }
    handleEl.style.display = 'flex';
    handleEl.style.transform = 'translateY(' + Math.round(y - 13) + 'px)';
    handleText.textContent = editLabel();
    handleText.style.color = editUsd(edit.price) >= 0 ? C.up : C.down;
  }
  function frame() {
    if (!edit) { rafOn = false; handleEl.style.display = 'none'; return; }
    placeHandle();
    requestAnimationFrame(frame);
  }
  function drawEdit() {
    if (editLine && candleSeries) { try { candleSeries.removePriceLine(editLine); } catch (e) {} }
    editLine = null;
    if (!edit || !candleSeries) { handleEl.style.display = 'none'; return; }
    if (edit.pending) {
      if (!candles.length) return;
      edit.pending = false;
      edit.price = defaultPrice();
      sendPrice(true);
    }
    editLine = candleSeries.createPriceLine({ price: edit.price, color: edit.color, lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: '' });
    handleEl.style.borderColor = edit.color;
    document.getElementById('handleDot').style.background = edit.color;
    if (!rafOn) { rafOn = true; requestAnimationFrame(frame); }
  }
  function setEditPrice(p) {
    if (!edit || p == null || !isFinite(p) || p <= 0) return;
    edit.price = roundPx(p);
    if (editLine) editLine.applyOptions({ price: edit.price });
    placeHandle();
  }
  function startEdit(e) {
    edit = e ? { id: e.id, kind: e.kind, side: e.side, open: num(e.open), k: num(e.k), costs: num(e.costs), point: num(e.point), color: e.kind === 'sl' ? C.down : C.up, price: 0 } : null;
    grabbing = false;
    if (edit) {
      // A new line needs candles on screen to pick its spot; until they arrive it waits.
      if (e.price != null) { edit.price = roundPx(num(e.price)); sendPrice(true); }
      else edit.pending = true;
    }
    renderLines(lastLines);
  }
  // Grab the line (or its label) and drag it; the chart doesn't pan while a line is held. Capture on
  // the document runs before the chart's own listeners, so stopping the event here keeps it from them.
  document.addEventListener('touchstart', function (e) {
    if (!edit || !e.touches || e.touches.length !== 1 || !candleSeries) return;
    var y = e.touches[0].clientY - chartTop();
    var ly = candleSeries.priceToCoordinate(edit.price);
    if (ly == null || Math.abs(y - ly) > 32) return;
    grabbing = true;
    grabOffset = y - ly;
    e.stopPropagation(); e.preventDefault();
  }, { capture: true, passive: false });
  document.addEventListener('touchmove', function (e) {
    if (!grabbing) return;
    e.stopPropagation(); e.preventDefault();
    var y = e.touches[0].clientY - chartTop() - grabOffset;
    setEditPrice(candleSeries.coordinateToPrice(y));
    sendPrice(false);
  }, { capture: true, passive: false });
  function endGrab(e) {
    if (!grabbing) return;
    grabbing = false;
    e.stopPropagation();
    sendPrice(true);
  }
  document.addEventListener('touchend', endGrab, { capture: true });
  document.addEventListener('touchcancel', endGrab, { capture: true });
  /** A tap: while editing it moves the line there; otherwise a tap on a position's line selects it. */
  function onChartClick(p) {
    if (!p || !p.point || !candleSeries) return;
    if (edit) { setEditPrice(candleSeries.coordinateToPrice(p.point.y)); sendPrice(true); return; }
    var l = lastLines, best = null, bestD = 18;
    ((l && l.positions) || []).forEach(function (pos) {
      [['open', pos.openPrice], ['sl', pos.sl], ['tp', pos.tp]].forEach(function (pair) {
        if (pair[1] == null) return;
        var y = candleSeries.priceToCoordinate(num(pair[1]));
        if (y == null) return;
        var d = Math.abs(p.point.y - y);
        if (d < bestD) { bestD = d; best = { id: pos.id, line: pair[0] }; }
      });
    });
    if (best) post({ type: 'tapPosition', id: best.id, line: best.line });
  }

  window.__recv = function (m) {
    try {
      if (m.type !== 'init' && !chart) return;
      if (m.type === 'init') init(m);
      else if (m.type === 'setData') setData(m.candles, m.fit);
      else if (m.type === 'sync') sync(m.candles, m.fit);
      else if (m.type === 'prepend') prepend(m.candles, m.exhausted);
      else if (m.type === 'update') update(m.candle);
      else if (m.type === 'shift') setShift(m.value);
      else if (m.type === 'lines') renderLines(m.lines);
      else if (m.type === 'edit') startEdit(m.edit);
      else if (m.type === 'indicators') { ind = m.config; applyIndicators(false); renderLegend(candles.length ? bar(candles[candles.length - 1]) : null, null); }
      else if (m.type === 'moreDone') { loadingMore = false; if (m.exhausted) exhausted = true; }
    } catch (e) { post({ type: 'error', message: m.type + ': ' + String(e && e.message || e) + ' ' + String(e && e.stack || '').split('\n').slice(0, 3).join(' | ') }); }
  };
  post({ type: 'ready' });
})();
`;

export const CHART_HTML = `<!doctype html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html,body{margin:0;padding:0;height:100%;background:${colors.bg};overflow:hidden;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
  #chart{position:absolute;inset:0;touch-action:none}
  #chart canvas{touch-action:none}
  #legend{position:absolute;left:10px;top:6px;right:70px;z-index:5;pointer-events:none;font:500 10.5px/1.5 -apple-system,Roboto,sans-serif;color:${colors.textMute}}
  #ohlc{display:flex;flex-wrap:wrap}
  #ohlc span{margin-right:5px;white-space:nowrap;font-variant-numeric:tabular-nums}
  #ohlc .sym{color:${colors.text};font-weight:700;margin-right:4px}
  #ohlc .tf{color:${colors.accent};font-weight:700;margin-right:8px}
  #ohlc i{color:${colors.textMute};font-style:normal;margin-right:2px}
  #ind span{margin-right:10px;white-space:nowrap;font-variant-numeric:tabular-nums}
  #handle{position:absolute;left:10px;top:0;z-index:6;display:none;align-items:center;gap:6px;height:24px;padding:0 9px 0 6px;border-radius:12px;border:1.5px solid;background:rgba(10,12,18,0.92);pointer-events:none;will-change:transform}
  #handleDot{width:10px;height:10px;border-radius:5px;box-shadow:0 0 0 3px rgba(255,255,255,0.12)}
  #handleText{font:600 11px/1 -apple-system,Roboto,sans-serif;white-space:nowrap;font-variant-numeric:tabular-nums}
  #handle .grip{color:${colors.textMute};font:700 11px/1 -apple-system,Roboto,sans-serif;letter-spacing:-1px}
</style>
</head><body>
<div id="legend"><div id="ohlc"></div><div id="ind"></div></div>
<div id="chart"></div>
<div id="handle"><span id="handleDot"></span><span id="handleText"></span><span class="grip">⇕</span></div>
<script>${LWC_SOURCE}</script>
<script>${CHART_SCRIPT}</script>
</body></html>`;
