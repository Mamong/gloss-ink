'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createTools = require('../packages/component-backend-dom/selector-query');
const turn = () => new Promise(resolve => setImmediate(resolve));
function remote() {
  const packets = [], pending = [], callbacks = [];
  const context = createTools().canvasContext(null, {canvasId: 'board', remote(packet) {
    packets.push(packet);
    return new Promise((resolve, reject) => pending.push({resolve, reject}));
  }});
  return {context, packets, pending, callbacks};
}
test('draw seals each batch immediately and releases callbacks only after its own receipt', async () => {
  const f = remote(), c = f.context;
  c.fillRect(1, 0, 1, 1); c.draw(false, () => f.callbacks.push('first'));
  c.fillRect(2, 0, 1, 1); c.draw(true, () => f.callbacks.push('second'));
  c.fillRect(3, 0, 1, 1);
  await turn();
  assert.deepEqual(f.packets.map(p => p.actions.map(a => a.args[0])), [[1]]);
  assert.deepEqual(f.callbacks, []);
  f.pending.shift().resolve(); await turn();
  assert.deepEqual(f.packets.map(p => p.actions.map(a => a.args[0])), [[1], [2]]);
  assert.deepEqual(f.callbacks, ['first']);
  assert.deepEqual(f.packets.map(p => p.reserve), [false, true]);
  f.pending.shift().resolve(); await turn();
  assert.deepEqual(f.callbacks, ['first', 'second']);
  const last = c.draw(true); await turn();
  assert.deepEqual(f.packets[2].actions.map(a => a.args[0]), [3]);
  f.pending.shift().resolve(); await last;
});
test('a pending font lookup cannot pull later commands into an earlier draw', async () => {
  let fontReady; const packets = [];
  const c = createTools().canvasContext(null, {canvasId:'board', remoteFont:() => new Promise(resolve => {fontReady = resolve;}), remote:async p => packets.push(p)});
  c.fillRect(1, 0, 1, 1); const first = c.draw();
  await turn(); c.fillRect(2, 0, 1, 1); const second = c.draw(true);
  c.fillRect(3, 0, 1, 1); fontReady('sans-serif');
  await Promise.all([first, second]);
  assert.deepEqual(packets.map(p => p.actions.map(a => a.args[0])), [[1], [2]]);
});
for (const mode of ['local', 'remote']) {
  test(`${mode} draw snapshots gradient stops before later mutations`, async () => {
    const stops = [], packets = [], tools = createTools();
    const canvas = {tagName:'CANVAS', width:10, height:10, getContext:() => ({clearRect(){}, fillRect(){}, createLinearGradient() {return {addColorStop(...stop) {stops.push(stop);}};}})};
    const c = tools.canvasContext(() => canvas, mode === 'remote' ? {canvasId:'board', remote:async p => packets.push(p)} : {});
    const gradient = c.createLinearGradient(0, 0, 1, 1); gradient.addColorStop(0, '#000');
    c.setFillStyle(gradient); c.fillRect(0, 0, 1, 1); const first = c.draw();
    gradient.addColorStop(1, '#fff'); await first;
    assert.deepEqual(mode === 'remote' ? packets[0].actions[0].args[0].__nowCanvasGradient.stops : stops, [[0, '#000']]);
  });
}
test('failed draw retains its batch for retry without contaminating an already submitted successor', async () => {
  const f = remote(), c = f.context;
  c.fillRect(1, 0, 1, 1); const first = c.draw();
  const failure = assert.rejects(first, /lost receipt/);
  c.fillRect(2, 0, 1, 1); const second = c.draw(true);
  await turn(); f.pending.shift().reject(new Error('lost receipt')); await failure; await turn();
  assert.deepEqual(f.packets[1].actions.map(a => a.args[0]), [2]);
  f.pending.shift().resolve(); await second;
  const retry = c.draw(true); await turn();
  assert.deepEqual(f.packets[2].actions.map(a => a.args[0]), [1]);
  f.pending.shift().resolve(); await retry;
});
test('local consecutive non-reserving draws leave the second batch on the canvas', async () => {
  const visible = [];
  const canvas = {tagName:'CANVAS', width:10, height:10, getContext:() => ({clearRect(){visible.length = 0;},fillRect(x){visible.push(x);}})};
  const c = createTools().canvasContext(() => canvas);
  c.fillRect(1, 0, 1, 1); const first = c.draw(false);
  c.fillRect(2, 0, 1, 1); const second = c.draw(false);
  await Promise.all([first, second]);
  assert.deepEqual(visible, [2]);
});
