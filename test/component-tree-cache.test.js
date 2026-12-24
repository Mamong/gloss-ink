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
function fixture(t, {remote = false, intercept, nested = false, pageTemplate, childTemplate, resolveComponent, childStyle = ''} = {}) {
  const browser = new JSDOM('<main id="weapp-root"></main>'), root = browser.window;
  root.scrollTo = () => {};
  const templates = {};
  for (const [route, template] of Object.entries({
    page: pageTemplate ?? '<view><bench wx:if="{{present}}" id="child" value="{{value}}"/><text id="echo">{{echo}}</text></view>',
    child: childTemplate ?? '<view><text class="child-value">{{value}}</text>' + (nested ? '<leaf/>' : '') + '</view>',
    leaf: '<text>Leaf</text>'
  })) {
    templates[route] = vm.runInThisContext('(' + compiler.compile(template, route + '.wxml', (...row) => {throw Error(JSON.stringify(row));}, {components: ['bench', 'leaf'], component: route !== 'page'}) + ')');
  }
  const calls = [], lifetimes = [];
  const protocol = dom.createViewProtocol();
  const engine = core.createComponentEngine();
  const registry = core.createInstanceRegistry({engine, port: protocol, usingComponents: {page: {bench: 'child', leaf: 'leaf'}, child: {leaf: 'leaf'}, leaf: {}}, resolveComponent: resolveComponent || (source => ({
    properties: {value: {type: Number, value: 0}},
    lifetimes: {attached() {lifetimes.push(source + ':attached');}, ready() {lifetimes.push(source + ':ready');}, detached() {lifetimes.push(source + ':detached');}}
  }))});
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
  const config = {templates, usingComponents: {page: {bench: 'child', leaf: 'leaf'}, child: {leaf: 'leaf'}, leaf: {}}, assets: {}, componentOptions: {}, externalStyleRules: {}, componentStyles: {child: childStyle, leaf: ''}, styleTokens: {page: 'page', child: 'child', leaf: 'leaf'},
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
for (const remote of [false, true]) {
  test(`${remote ? 'remote' : 'local'} siblings all attach before any ready hook in the same render`, async t => {
    const f = fixture(t, {remote, pageTemplate: '<view><bench wx:for="{{rows}}" wx:key="*this" id="child-{{item}}"/><leaf id="tail"/></view>'});
    f.pageObject.data.rows = ['a'];
    await finish(f.view.show());
    assert.deepEqual(f.lifetimes, ['child:attached', 'leaf:attached', 'child:ready', 'leaf:ready']);
    const tail = f.registry.select(f.page.id, '#tail', false);
    f.lifetimes.length = 0;
    await f.update({rows: ['a','b','c']});
    assert.deepEqual(f.lifetimes, ['child:attached', 'child:attached', 'child:ready', 'child:ready']);
    const flushes = f.calls.filter(call => call.method === 'component.ready');
    assert.deepEqual(flushes.map(call => call.value.ids.length), [2, 2]);
    assert.equal(f.registry.select(f.page.id, '#tail', false), tail);
    await f.update({echo: 'unrelated'});
    assert.equal(f.calls.filter(call => call.method === 'component.ready').length, 2);
  });
}
test('the parent receipt is held through the deferred ready batch', {timeout: 5000}, async t => {
  let readyArrives, release;
  const seen = new Promise(resolve => {readyArrives = resolve;});
  const gate = new Promise(resolve => {release = resolve;});
  const f = fixture(t, {remote: true, pageTemplate: '<bench/><leaf/>', intercept(message, run) {
    if (message.method !== 'component.ready') return run();
    readyArrives(message); return gate.then(run);
  }});
  const receipt = f.view.show();
  let request;
  try {
    request = await seen;
    const invalid = ids => f.registry.driver.request({...request, value: {ids}});
    const [first] = request.value.ids;
    assert.throws(() => invalid([first, first]), {code: 'INVALID_ARGUMENT'});
    assert.throws(() => invalid([first, f.page.id]), {code: 'INSTANCE_SCOPE'});
    assert.equal(receipt.settled, false);
    assert.deepEqual(f.lifetimes, ['child:attached', 'leaf:attached']);
  } finally {release();}
  await finish(receipt);
  f.registry.driver.request(request); // A retry cannot fire either ready twice.
  assert.deepEqual(f.lifetimes, ['child:attached', 'leaf:attached', 'child:ready', 'leaf:ready']);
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

for (const loadingBranch of ['wx:else', 'wx:if="{{!present}}"']) {
  test('remote page roots keep a plain loading branch until its replacement is ready (' + loadingBranch + ')', async t => {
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
      pageTemplate: '<bench wx:if="{{present}}" id="child" value="{{value}}"/><text ' + loadingBranch + ' id="loading">loading</text><button id="pager">Next</button>'
    });
    await finish(f.view.show());
    await f.update({present: false});
    assert.equal(f.root.document.getElementById('loading').textContent, 'loading');
    replacing = true;
    await f.update({present: true});
    assert.ok(f.root.document.getElementById('child'));
  });
}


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

test('remote flattened keyed branch prepares the same component source before replacing all old roots', {timeout: 5000}, async t => {
  let f, replacing = false;
  const events = [];
  f = fixture(t, {
    remote: true,
    pageTemplate: '<block wx:for="{{rows}}" wx:key="id"><block wx:if="{{item.open}}"><bench id="old-{{item.id}}"/><text id="marker">old</text></block><block wx:else><bench id="new-{{item.id}}"/><text id="replacement">new</text></block></block><text id="tail">tail</text>',
    intercept(message, run) {
      const get = id => f.root.document.getElementById(id);
      if (replacing && message.method === 'component.create') {
        events.push('create');
        assert.ok(get('old-a'));
        assert.ok(get('marker'));
        assert.equal(get('new-a'), null);
      }
      if (replacing && message.method === 'component.destroy' && events.length < 2) {
        events.push('destroy');
        assert.equal(get('old-a'), null);
        assert.equal(get('marker'), null);
        assert.equal(get('new-a').nextElementSibling, get('replacement'));
        assert.equal(get('replacement').nextElementSibling, get('tail'));
      }
      return run();
    }
  });
  const get = id => f.root.document.getElementById(id);
  f.pageObject.data.rows = [{id: 'a', open: true}];
  await finish(f.view.show());
  const old = f.registry.select(f.page.id, '#old-a', false);
  replacing = true;
  await f.update({rows: [{id: 'a', open: false}]});
  assert.deepEqual(events, ['create', 'destroy']);
  assert.ok(get('new-a'));
  assert.notEqual(f.registry.select(f.page.id, '#new-a', false), old);
});

test('remote keyed replacement prepares the new row before destroying the old instance, without showing both', {timeout: 5000}, async t => {
  let f, replacing = false;
  const events = [];
  f = fixture(t, {
    remote: true,
    pageTemplate: '<view><view wx:for="{{rows}}" wx:key="*this" id="row-{{item}}"><bench/></view></view>',
    intercept(message, run) {
      const get = id => f.root.document.getElementById(id);
      if (replacing && message.method === 'component.create') {
        events.push('create');
        assert.ok(get('row-old'));
        assert.equal(get('row-new'), null);
        assert.ok(!f.lifetimes.includes('child:detached'));
      }
      if (replacing && message.method === 'component.destroy' && events.length < 2) {
        events.push('destroy');
        assert.equal(get('row-old'), null);
        assert.ok(get('row-new'));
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
  assert.deepEqual(events, ['create', 'destroy']);
  assert.deepEqual(f.lifetimes, ['child:attached', 'child:ready', 'child:detached', 'child:attached', 'child:ready']);
});

test('keyed multi-root row rotation delivers moved only for the displaced row', {timeout: 5000}, async t => {
  const f = fixture(t, {
    remote: true,
    pageTemplate: '<text id="before">before</text><block wx:for="{{rows}}" wx:key="*this"><view id="row-{{item}}"><bench id="child-{{item}}"/></view><text id="label-{{item}}">{{item}}</text></block><text id="after">after</text>'
  });
  const root = f.root.document, get = id => root.getElementById(id);
  f.pageObject.data.rows = ['b', 'c', 'd'];
  await finish(f.view.show());
  const kept = new Map(['b','c','d'].map(key => [key, get('child-' + key)]));
  const old = f.commits().find(message => message.ownerId === f.page.id);
  const childId = old.value.nodes.find(node => node.elementId === 'child-b').componentId;
  const start = f.calls.length;
  await f.update({rows: ['c', 'd', 'b']});
  assert.deepEqual([...get('before').parentNode.children].map(el => el.id), ['before','row-c','label-c','row-d','label-d','row-b','label-b','after']);
  for (const [key, element] of kept) assert.equal(get('child-' + key), element);
  const calls = f.calls.slice(start);
  assert.deepEqual(calls.filter(call => call.method === 'component.move').map(call => call.value.id), [childId]);
  assert.ok(!calls.some(call => ['component.create', 'component.destroy'].includes(call.method)));
});

test('keyed mixed gaps expose only committed siblings and relations to attached hooks', async t => {
  const snapshots = [], phases = [];
  let host, observe = false;
  const ids = list => list.map(node => node.id);
  const f = fixture(t, {
    remote: true,
    pageTemplate: '<bench id="list" rows="{{rows}}"/>',
    childTemplate: '<block wx:for="{{rows}}" wx:key="*this"><leaf id="{{item}}" class="row"/><text id="label-{{item}}">{{item}}</text></block><text id="tail">tail</text>',
    resolveComponent(source) {
      if (source === 'child') return {properties: {rows: Array}, relations: {leaf: {type: 'child'}}};
      return {
        relations: {child: {type: 'parent', linked(parent) {
          if (observe) snapshots.push(['linked', this.id, ids(parent.getRelationNodes('leaf'))]);
        }}},
        lifetimes: {
          created() {if (observe) phases.push('create:' + this.id);},
          attached() {
            if (!observe) return;
            phases.push('attach:' + this.id);
            snapshots.push(['attached', this.id, ids(host.selectAllComponents('.row')), ids(host.getRelationNodes('leaf'))]);
          },
          detached() {if (observe) phases.push('detach:' + this.id);},
          ready() {if (observe) phases.push('ready:' + this.id);}
        }
      };
    }
  });
  f.pageObject.data.rows = ['c', 'd', 'b'];
  await finish(f.view.show());
  host = f.registry.select(f.page.id, '#list', false);
  const c = host.selectComponent('#c');
  observe = true;
  const start = f.commits().length;
  await f.update({rows: ['e', 'c', 'f', 'b', 'g', 'h']});
  assert.deepEqual(phases, ['create:e', 'create:f', 'create:g', 'create:h', 'attach:e', 'detach:d', 'attach:f', 'attach:g', 'attach:h', 'ready:e', 'ready:f', 'ready:g', 'ready:h']);
  assert.deepEqual(snapshots, [
    ['attached', 'e', ['e','c','d','b'], ['c','d','b']], ['linked', 'e', ['e','c','d','b']],
    ['attached', 'f', ['e','c','f','b'], ['e','c','b']], ['linked', 'f', ['e','c','f','b']],
    ['attached', 'g', ['e','c','f','b','g','h'], ['e','c','f','b']], ['linked', 'g', ['e','c','f','b','g']],
    ['attached', 'h', ['e','c','f','b','g','h'], ['e','c','f','b','g']], ['linked', 'h', ['e','c','f','b','g','h']]
  ]);
  const segments = f.commits().slice(start).filter(({value}) => value.baseRevision !== undefined).map(({value}) => value);
  assert.deepEqual(segments.map(segment => segment.remove.length), [0, 2, 0]);
  assert.deepEqual(segments.map(segment => segment.nodes.map(node => node.elementId)), [['e','label-e'], ['f','label-f'], ['g','label-g','h','label-h']]);
  assert.deepEqual(segments.slice(1).map(segment => segment.baseRevision), segments.slice(0, -1).map(segment => segment.revision));
  assert.equal(host.selectComponent('#c'), c);
  const get = id => f.registry.mount(host).querySelector('#' + id);
  assert.equal(get('label-h').nextElementSibling, get('tail'));
  observe = false;
  // Now replace adjacent multi-root rows at the start and delete/reinsert the
  // tail, whose old boundary is itself removed. The footer remains the anchor.
  await f.update({rows: ['j', 'k', 'c', 'f', 'b', 'z']});
  assert.deepEqual(ids(host.getRelationNodes('leaf')), ['j','k','c','f','b','z']);
  assert.equal(host.selectComponent('#c'), c);
  assert.equal(get('label-z').nextElementSibling, get('tail'));
  assert.equal(get('label-h'), null);
});

test('a mixed insert/remove with surviving rows reordered keeps the full commit path', async t => {
  const f = fixture(t, {remote: true, pageTemplate: '<bench wx:for="{{rows}}" wx:key="*this" id="{{item}}" class="row"/>'});
  f.pageObject.data.rows = ['a','b','c','d'];
  await finish(f.view.show());
  const keep = f.registry.select(f.page.id, '#c', false), start = f.commits().length;
  await f.update({rows: ['e','c','b','f']});
  assert.equal(f.registry.select(f.page.id, '#c', false), keep);
  assert.deepEqual(f.registry.select(f.page.id, '.row', true).map(node => node.id), ['e','c','b','f']);
  assert.ok(f.commits().slice(start).every(({value}) => value.baseRevision === undefined));
});

test('invalid tree segments do not modify topology or consume its revision', async t => {
  const f = fixture(t, {remote: true, nested: true});
  await finish(f.view.show());
  const {value: initial} = f.commits().find(({ownerId}) => ownerId === f.page.id);
  const old = initial.nodes.find(node => node.elementId === 'child'), echo = initial.nodes.find(node => node.elementId === 'echo');
  const nested = f.commits().find(({ownerId, value}) => ownerId === old.componentId && value.nodes.some(node => node.componentId));
  const foreign = nested.value.nodes.find(node => node.componentId);
  const newNode = {...old, nodeId: 'injected', elementId: 'injected'};
  delete newNode.componentId;
  const send = value => f.registry.driver.request({version: 1, ownerId: f.page.id, method: 'tree.commit', value});
  const original = f.registry.select(f.page.id, '#child', false);
  const segment = {revision: initial.revision + 1, baseRevision: initial.revision, parentNodeId: old.parentNodeId, before: echo.nodeId, remove: [old.nodeId], nodes: [newNode]};
  const stale = {...segment, baseRevision: initial.revision - 1};
  const wrongAnchor = {...segment, before: old.parentNodeId};
  const removedAnchor = {...segment, before: old.nodeId};
  const wrongParent = {...segment, remove: [old.parentNodeId]};
  const foreignChild = {...segment, nodes: [newNode, {...foreign, parentNodeId: newNode.nodeId, nodeId: 'foreign'}]};
  for (const [value, code] of [[stale, 'INSTANCE_TREE'], [wrongAnchor, 'INSTANCE_TREE'], [removedAnchor, 'INSTANCE_TREE'], [wrongParent, 'INSTANCE_TREE'], [foreignChild, 'INSTANCE_SCOPE']]) {
    assert.throws(() => send(value), {code});
    assert.equal(f.registry.select(f.page.id, '#child', false), original);
  }
  assert.deepEqual(send(segment), {revision: segment.revision}, 'the same revision remains available');
  assert.equal(f.registry.select(f.page.id, '#child', false), null);
  assert.throws(() => send(segment), {code: 'INSTANCE_TREE'}, 'late delivery of a committed segment cannot replay it');
});

for (const applied of [false, true]) {
  test('a failed second keyed segment recovers by full resync (' + (applied ? 'lost reply' : 'rejected request') + ')', {timeout: 5000}, async t => {
    const initial = ['c','d','b'], next = ['e','c','f','b'];
    const phases = new Map();
    let f, commits = 0, fault, release;
    const reached = new Promise(resolve => {fault = resolve;});
    const visible = () => [...f.root.document.querySelectorAll('.row')].map(element => element.id);
    const selected = () => f.registry.select(f.page.id, '.row', true).map(node => node.id);
    f = fixture(t, {
      remote: true,
      pageTemplate: '<bench wx:for="{{rows}}" wx:key="*this" id="{{item}}" class="row"/><text id="tail">tail</text>',
      resolveComponent() {
        const record = (instance, name) => {
          if (!phases.has(instance)) phases.set(instance, []);
          phases.get(instance).push(name);
        };
        return {lifetimes: {
          created() {record(this, 'created');}, attached() {record(this, 'attached');},
          detached() {record(this, 'detached');}, ready() {record(this, 'ready');}
        }};
      },
      intercept(message, run) {
        if (message.ownerId !== f.page.id || message.method !== 'tree.commit' || message.value.baseRevision === undefined) return run();
        if (++commits === 1) {
          assert.deepEqual(visible(), ['e','c','d','b']);
          assert.deepEqual(selected(), initial);
          return run();
        }
        if (commits !== 2) return run();
        if (applied) run();
        fault();
        return new Promise((resolve, reject) => {release = () => applied ? resolve({}) : reject(Object.assign(new Error('rejected segment'), {code: 'INSTANCE_TREE'}));});
      }
    });
    f.pageObject.data.rows = initial;
    await finish(f.view.show());
    const footer = f.root.document.getElementById('tail');
    let completed = 0;
    const update = f.update({rows: next}).then(() => {completed++;});
    const failed = assert.rejects(update, {code: 'INSTANCE_TREE'});
    await reached;
    assert.deepEqual(visible(), next, 'the delayed transport never leaves a footer-only intermediate view');
    assert.deepEqual(selected(), applied ? next : ['e','c','d','b']);
    assert.equal(f.root.document.getElementById('tail'), footer);
    assert.equal(completed, 0);
    release();
    await failed;
    const footerOnly = [];
    const observer = new f.root.MutationObserver(() => {
      if (f.root.document.getElementById('tail') && !visible().length) footerOnly.push(true);
    });
    observer.observe(footer.parentNode, {childList: true});
    try {await f.update({}).then(() => {completed++;});} finally {observer.disconnect();}
    assert.deepEqual(footerOnly, [], 'reset removes old page roots together');
    assert.equal(completed, 1);
    assert.deepEqual(visible(), next);
    assert.deepEqual(selected(), next);
    assert.deepEqual(f.registry.inspect(), {instances: 5, components: 4, placements: 4});
    assert.equal(f.commits().findLast(({ownerId}) => ownerId === f.page.id).value.baseRevision, undefined);
    const live = new Set(f.registry.select(f.page.id, '.row', true));
    for (const [instance, trace] of phases) {
      if (live.has(instance)) assert.deepEqual(trace, ['created','attached','ready']);
      else assert.ok(['created','created,attached,detached','created,attached,ready,detached'].includes(trace.join(',')), trace.join(','));
    }
  });
}

test('independent conditions keep the old presentation until the next one is prepared', {timeout: 5000}, async t => {
  const events = [], snapshots = [];
  const childStyle = '.child-value { color: red; }';
  let f;
  f = fixture(t, {
    remote: true,
    childStyle,
    pageTemplate: '<view><bench wx:if="{{loading}}" id="loading"/><view wx:if="{{!loading}}" id="results"><leaf id="row"/></view><view wx:if="{{!loading}}" id="footer"/></view>',
    resolveComponent(source) {
      return {lifetimes: {
        created() {events.push(source + ':created');},
        attached() {
          events.push(source + ':attached');
          assert.equal(f.registry.select(f.page.id, source === 'child' ? '#loading' : '#row', false), this);
        },
        detached() {events.push(source + ':detached');},
        ready() {events.push(source + ':ready');}
      }};
    },
    intercept(message, run) {
      if (message.method === 'component.create' || message.method === 'component.destroy') {
        const doc = f.root.document;
        const loading = doc.getElementById('loading');
        snapshots.push({method: message.method, loading: !!loading, styled: loading?.shadowRoot.querySelector('style')?.textContent === childStyle,
          inert: doc.getElementById('loading')?.inert === true, results: !!doc.getElementById('results'), footer: !!doc.getElementById('footer')});
      }
      return run();
    }
  });
  await finish(f.view.show());
  events.length = snapshots.length = 0;
  await f.update({loading: true});
  assert.deepEqual(events, ['child:created', 'child:attached', 'leaf:detached', 'child:ready']);
  assert.deepEqual(snapshots, [
    {method:'component.create', loading:false, styled:false, inert:false, results:true, footer:true},
    {method:'component.destroy', loading:true, styled:true, inert:false, results:false, footer:false}
  ]);

  const loading = f.root.document.getElementById('loading');
  events.length = snapshots.length = 0;
  await f.update({loading: false});
  assert.deepEqual(events, ['child:detached', 'leaf:created', 'leaf:attached', 'leaf:ready']);
  assert.deepEqual(snapshots, [
    {method:'component.destroy', loading:true, styled:true, inert:true, results:false, footer:false},
    {method:'component.create', loading:true, styled:true, inert:true, results:false, footer:false}
  ]);
  assert.equal(f.root.document.getElementById('loading'), null);
  assert.ok(!Array.from(loading.shadowRoot.querySelectorAll('style')).some(style => style.textContent === childStyle));
  assert.ok(f.root.document.getElementById('results'));
  assert.ok(f.root.document.getElementById('footer'));
});
