'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');
const core = require('../packages/component-engine');
const ui = require('../packages/builtin-components');
const dom = require('../packages/component-backend-dom');
const compiler = require('../packages/template-compiler').createTemplateCompiler(ui.createBuiltinCatalog());
const finish = receipt => receipt?.done || Promise.resolve();
function fixture(t, {remote = false, intercept, nested = false, pageTemplate} = {}) {
  const browser = new JSDOM('<main id="weapp-root"></main>'), root = browser.window;
  root.scrollTo = () => {};
  const templates = {};
  for (const [route, template] of Object.entries({
    page: pageTemplate ?? '<view><bench wx:if="{{present}}" id="child" value="{{value}}"/><text id="echo">{{echo}}</text></view>',
    child: '<view><text class="child-value">{{value}}</text>' + (nested ? '<leaf/>' : '') + '</view>',
    leaf: '<text>Leaf</text>'
  })) {
    templates[route] = vm.runInThisContext('(' + compiler.compile(template, route + '.wxml', (...row) => {throw Error(JSON.stringify(row));}, {components: ['bench', 'leaf'], component: route !== 'page'}) + ')');
  }
  const calls = [], lifetimes = [];
  const protocol = dom.createViewProtocol();
  const engine = core.createComponentEngine();
  const registry = core.createInstanceRegistry({engine, port: protocol, usingComponents: {page: {bench: 'child', leaf: 'leaf'}, child: {leaf: 'leaf'}, leaf: {}}, resolveComponent: source => ({
    properties: {value: {type: Number, value: 0}},
    lifetimes: {attached() {lifetimes.push(source + ':attached');}, ready() {lifetimes.push(source + ':ready');}, detached() {lifetimes.push(source + ':detached');}}
  })});
  const pageObject = {data: {present: true, value: 1, echo: 'first'}, change() {}};
  const page = registry.registerPage(pageObject, 'page');
  const instances = {connect: registry.driver.connect, request(message) {
    if (message.method === 'data') return registry.driver.request(message);
    calls.push({ownerId: message.ownerId, method: message.method, value: message.value});
    const invoke = () => {
      const run = () => {try {return registry.driver.request(message);} catch (error) {if (message.method === 'component.destroy' && error.code === 'PAGE_UNLOADED') return {}; throw error;}};
      return intercept ? intercept(message, run) : run();
    };
    return remote ? Promise.resolve().then(invoke) : invoke();
  }};
  const config = {templates, usingComponents: {page: {bench: 'child', leaf: 'leaf'}, child: {leaf: 'leaf'}, leaf: {}}, assets: {}, componentOptions: {}, externalStyleRules: {}, componentStyles: {child: '', leaf: ''}, styleTokens: {page: 'page', child: 'child', leaf: 'leaf'},
    componentViews: dom.createComponentViews, logicalEvents: core.createLogicalEvents, projectionPlanner: core.createProjectionPlanner, childReconciler: core.createChildReconciler, templateEvaluator: core.createTemplateEvaluator, builtinComponents: ui.createBrowserComponents,
    interactions: ui.createWeappInteractions, textInput: ui.createTextInputRuntime, formRuntime: ui.createFormRuntime, selectorQuery: dom.createSelectorQueryTools, componentSelector: core.createComponentSelector};
  const backend = dom.createDomBackend({root, config, remote, Error: core.ComponentError, viewProtocol: protocol, instances, visual: registry.visual, customEvents: new WeakMap()});
  const view = backend(page.id, 'page');
  const update = async changes => {Object.assign(pageObject.data, changes); view.markChanges(changes); await finish(view.render());};
  t.after(async () => {await finish(view.destroy()); registry.destroy(page.id); await new Promise(resolve => setImmediate(resolve)); root.close();});
  return {root, view, update, lifetimes, registry, calls, page, pageObject, backend, commits: () => calls.filter(x => x.method === 'tree.commit'), attaches: () => calls.filter(x => x.method === 'component.attach')};
}
for (const remote of [false, true]) {
  const mode = remote ? 'asynchronous remote port' : 'synchronous local port';
  test(mode + ' reuses acknowledged topology while refreshing data and child text', async t => {
    const f = fixture(t, {remote}); await finish(f.view.show());
    const count = f.commits().length; assert.ok(count >= 2);
    await f.update({echo: 'changed'}); await f.update({value: 8});
    assert.equal(f.commits().length, count);
    assert.ok(f.calls.filter(x => x.method === 'component.properties').length >= 2);
    assert.equal(f.root.document.querySelector('#echo').textContent, 'changed');
    assert.equal(f.root.document.querySelector('#child').shadowRoot.querySelector('.child-value').textContent, '8');
    assert.deepEqual(f.lifetimes, ['child:attached', 'child:ready']);
  });
  test(mode + ' commits ID and class changes and preserves component selectors', async t => {
    const f = fixture(t, {remote, pageTemplate: '<view><bench id="{{nodeId}}" class="{{classes}}" value="{{value}}"/></view>'});
    Object.assign(f.pageObject.data, {nodeId: 'before', classes: 'a'}); await finish(f.view.show());
    const child = f.registry.select(f.page.id, '#before', false), count = f.commits().length;
    await f.update({nodeId: 'after', classes: 'b c'});
    assert.equal(f.commits().length, count + 1);
    assert.equal(f.registry.select(f.page.id, '#before', false), null);
    assert.equal(f.registry.select(f.page.id, '.b.c', false), child);
    await f.update({value: 9}); assert.equal(f.commits().length, count + 1);
  });
  for (const acknowledgment of ['missing', 'wrong revision']) {
    test(mode + ' retries a topology with ' + acknowledgment + ' acknowledgment', async t => {
      const f = fixture(t, {remote, pageTemplate: '<text>{{echo}}</text>', intercept(message, run) {
        const reply = run(); return message.method === 'tree.commit' && message.value.revision === 1 ? (acknowledgment === 'missing' ? {} : {revision: 999}) : reply;
      }});
      await finish(f.view.show()); assert.equal(f.commits().length, 1);
      await f.update({echo: 'retry'}); assert.equal(f.commits().length, 2);
      await f.update({echo: 'cached'}); assert.equal(f.commits().length, 2);
      assert.deepEqual(f.commits().map(x => x.value.revision), [1, 2]);
    });
  }
  test(mode + ' commits conditional destruction and replacement component identity', async t => {
    const f = fixture(t, {remote}); await finish(f.view.show());
    const first = f.registry.select(f.page.id, '#child', false), count = f.commits().length;
    await f.update({present: false}); assert.equal(f.registry.select(f.page.id, '#child', false), null);
    await f.update({present: true}); assert.notEqual(f.registry.select(f.page.id, '#child', false), first);
    assert.ok(f.commits().length >= count + 3);
    assert.deepEqual(f.lifetimes, ['child:attached', 'child:ready', 'child:detached', 'child:attached', 'child:ready']);
  });
  test(mode + ' preserves a move notification when physical order repairs to the same topology', async t => {
    const f = fixture(t, {remote, pageTemplate: '<view><text id="a">{{echo}}</text><text id="b">B</text></view>'});
    await finish(f.view.show()); const before = f.commits()[0].value.nodes;
    const a = f.root.document.querySelector('#a'), b = f.root.document.querySelector('#b'); a.parentNode.insertBefore(b, a);
    await f.update({echo: 'repair'});
    assert.equal(f.commits().length, 2); assert.deepEqual(f.commits()[1].value.nodes, before);
    assert.ok(f.commits()[1].value.moved.length > 0);
    await f.update({echo: 'steady'}); assert.equal(f.commits().length, 2);
  });
}
test('pending tree acknowledgments retain the parent receipt and ready lifecycle', async t => {
  let release, started;
  const began = new Promise(resolve => {started = resolve;});
  const f = fixture(t, {remote: true, intercept(message, run) {
    if (message.method !== 'tree.commit' || message.value.revision !== 1 || release) return run();
    started(); return new Promise(resolve => {release = () => resolve(run());});
  }});
  const receipt = f.view.show(); let settled = false; receipt.done.then(() => {settled = true;});
  await began; assert.equal(settled, false); assert.deepEqual(f.lifetimes, []);
  release(); await finish(receipt); assert.equal(settled, true);
  assert.deepEqual(f.lifetimes, ['child:attached', 'child:ready']);
});
test('a newly created view sends topology even for an empty tree', async t => {
  const f = fixture(t, {remote: true, pageTemplate: ''});
  // Use a node-free conditional tree so the first empty topology must be acknowledged.
  f.pageObject.data.present = false;
  await finish(f.view.show()); const before = f.commits().length;
  await finish(f.view.destroy());
  const page = f.registry.registerPage({data: {present: false}}, 'page'), replacement = f.backend(page.id, 'page');
  t.after(async () => {await finish(replacement.destroy()); f.registry.destroy(page.id);});
  await finish(replacement.show()); assert.ok(f.commits().length > before);
  assert.equal(f.commits().filter(x => x.ownerId === page.id)[0].value.revision, 1);
});
test('setData callback observes updated child DOM when topology is reused', async t => {
  const f = fixture(t, {remote: true}); await finish(f.view.show()); const before = f.commits().length;
  const child = f.registry.select(f.page.id, '#child', false);
  const observed = await new Promise(resolve => child.setData({value: 42}, () => resolve(f.root.document.querySelector('#child').shadowRoot.querySelector('.child-value').textContent)));
  assert.equal(observed, '42'); assert.equal(f.commits().length, before);
});
test('nested child renders preserve properties and attached ordering with cached trees', async t => {
  const f = fixture(t, {remote: true, nested: true}); await finish(f.view.show()); const before = f.commits().length;
  await f.update({value: 4}); await f.update({echo: 'again'});
  assert.equal(f.commits().length, before);
  assert.ok(f.lifetimes.indexOf('child:attached') < f.lifetimes.indexOf('leaf:attached'));
  assert.equal(f.lifetimes.filter(x => x === 'leaf:ready').length, 1);
});

test('a failed render preserves its error and the next show restores the view and event bindings', async t => {
  let rejectAttach = false, attachments = 0;
  const f = fixture(t, {
    remote: true,
    pageTemplate: '<view><bench wx:if="{{present}}" id="child" value="{{value}}"/><button id="echo" bindtap="handleTap">{{echo}}</button></view>',
    intercept(message, run) {
      if (rejectAttach && message.method === 'component.attach') {
        rejectAttach = false;
        throw Object.assign(new Error('transient attach failure'), {code: 'VIEW_RENDER'});
      }
      if (message.method === 'component.attach') attachments++;
      return run();
    }
  });
  let taps = 0;
  f.pageObject.handleTap = event => {if (event.type === 'tap') taps++;};
  f.pageObject.data.present = false;
  await finish(f.view.show());
  rejectAttach = true;
  await assert.rejects(f.update({present: true, echo: 'interrupted'}), {message: 'transient attach failure'});
  f.view.hide();
  f.pageObject.data.echo = 'restored';
  await finish(f.view.show());
  assert.equal(f.root.document.querySelectorAll('#child').length, 1);
  assert.equal(f.root.document.querySelector('#echo').textContent, 'restored');
  assert.equal(attachments, 1);
  f.root.document.querySelector('#echo').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(taps, 1);
  const child = f.root.document.querySelector('#child');
  await f.update({echo: 'incremental', value: 17});
  assert.strictEqual(f.root.document.querySelector('#child'), child);
  assert.equal(child.shadowRoot.querySelector('.child-value').textContent, '17');
});

test('an update queued behind a failed patch recovers without duplicating partially inserted nodes', async t => {
  let rejectProperties;
  let holdProperties = false;
  const f = fixture(t, {
    remote: true,
    pageTemplate: '<view><text wx:if="{{insert}}" id="partial">{{echo}}</text><bench id="child" value="{{value}}"/></view>',
    intercept(message, run) {
      if (holdProperties && message.method === 'component.properties') {
        holdProperties = false;
        return new Promise((_resolve, reject) => {rejectProperties = reject;});
      }
      return run();
    }
  });
  await finish(f.view.show());
  holdProperties = true;
  const first = f.update({insert: true, value: 3});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof rejectProperties, 'function');
  assert.equal(f.root.document.querySelectorAll('#partial').length, 1);
  const following = f.update({echo: 'recovered queue', value: 4});
  const originalFailure = assert.rejects(first, {message: 'transient properties failure'});
  rejectProperties(new Error('transient properties failure'));
  await originalFailure;
  await following;
  const nodes = f.root.document.querySelectorAll('#partial');
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].textContent, 'recovered queue');
  assert.equal(f.root.document.querySelector('#child').shadowRoot.querySelector('.child-value').textContent, '4');
});

test('remote page roots detach obsolete branches before a delayed component destroy', async t => {
  let f, releaseDestroy, destroyStarted, replacing = false;
  const destroyGate = new Promise(resolve => {releaseDestroy = resolve;});
  const destroyBegan = new Promise(resolve => {destroyStarted = resolve;});
  const intercept = (message, run) => {
    if (message.method === 'component.destroy') {
      destroyStarted();
      return destroyGate.then(run);
    }
    if (replacing && message.method === 'component.create' && message.value.source === 'child') {
      assert.ok(f.root.document.getElementById('loading'),
        'the old page-root branch remains visible while the replacement is prepared');
    }
    return run();
  };
  f = fixture(t, {
    remote: true,
    intercept,
    pageTemplate: '<bench wx:if="{{present}}" id="child" value="{{value}}"/><text wx:else id="loading">loading</text>'
  });
  await finish(f.view.show());
  const update = f.update({present: false});
  await destroyStarted;
  assert.equal(f.root.document.getElementById('child'), null,
    'the obsolete component must leave layout before its destroy acknowledgement');
  releaseDestroy();
  await update;
  assert.equal(f.root.document.getElementById('loading').textContent, 'loading');
  replacing = true;
  await f.update({present: true});
  assert.ok(f.root.document.getElementById('child'));
});

test('remote page roots keep a plain loading branch until its replacement is ready', async t => {
  let f, replacing = false;
  const intercept = (message, run) => {
    if (replacing && message.method === 'component.create' && message.value.source === 'child') {
      assert.ok(f.root.document.getElementById('loading'),
        'the old page-root branch remains visible while the replacement is prepared');
    }
    return run();
  };
  f = fixture(t, {
    remote: true,
    intercept,
    pageTemplate: '<bench wx:if="{{present}}" id="child" value="{{value}}"/><text wx:else id="loading">loading</text>'
  });
  await finish(f.view.show());
  await f.update({present: false});
  assert.equal(f.root.document.getElementById('loading').textContent, 'loading');
  replacing = true;
  await f.update({present: true});
  assert.ok(f.root.document.getElementById('child'));
});


test('remote conditional alternates swap before asynchronous cleanup in both directions', {timeout: 5000}, async t => {
  const gate = () => {
    let enter, release;
    const entered = new Promise(resolve => {enter = resolve;});
    const blocked = new Promise(resolve => {release = resolve;});
    return {entered, enter, release, blocked};
  };
  let holdCreate, holdDestroy;
  const f = fixture(t, {
    remote: true,
    pageTemplate: '<view><bench wx:if="{{present}}" id="loading"/><view wx:else id="results"><leaf/></view><button id="pager">Next</button></view>',
    intercept(message, run) {
      if (message.method === 'component.create' && holdCreate) {
        const current = holdCreate;
        holdCreate = null;
        current.enter();
        return current.blocked.then(run);
      }
      if (message.method === 'component.destroy' && holdDestroy) {
        const current = holdDestroy;
        holdDestroy = null;
        current.enter();
        return current.blocked.then(run);
      }
      return run();
    }
  });
  const get = id => f.root.document.getElementById(id);
  await finish(f.view.show());
  for (const [present, outgoing, incoming] of [[false, 'loading', 'results'], [true, 'results', 'loading']]) {
    const creation = holdCreate = gate(), cleanup = holdDestroy = gate();
    const update = f.update({present});
    try {
      await creation.entered;
      assert.ok(get(outgoing));
      assert.equal(get(incoming), null);
      assert.ok(get('pager'));
      creation.release();
      await cleanup.entered;
      assert.equal(get(outgoing), null);
      assert.ok(get(incoming));
      assert.equal(get('pager').previousElementSibling, get(incoming));
      const host = incoming === 'loading' ? get(incoming) : get(incoming).firstElementChild;
      assert.match(host.shadowRoot.textContent, incoming === 'loading' ? /0/ : /Leaf/);
    } finally {
      creation.release();
      cleanup.release();
      await update;
    }
    assert.equal(get(outgoing), null);
    assert.ok(get(incoming));
  }
});

test('remote keyed component wrappers remove old layout and lifetimes before creating new rows', {timeout: 5000}, async t => {
  let f, replacing = false;
  f = fixture(t, {
    remote: true,
    pageTemplate: '<view><view wx:for="{{rows}}" wx:key="*this" id="row-{{item}}"><bench/></view></view>',
    intercept(message, run) {
      if (replacing && message.method === 'component.destroy') assert.equal(f.root.document.getElementById('row-old'), null);
      if (replacing && message.method === 'component.create') {
        assert.equal(f.root.document.getElementById('row-old'), null);
        assert.ok(f.lifetimes.includes('child:detached'));
      }
      return run();
    }
  });
  f.pageObject.data.rows = ['old'];
  await finish(f.view.show());
  assert.ok(f.root.document.getElementById('row-old'));
  replacing = true;
  await f.update({rows: ['new']});
  assert.ok(f.root.document.getElementById('row-new'));
});
