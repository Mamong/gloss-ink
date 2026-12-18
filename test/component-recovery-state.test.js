'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {load,modes}=require('./helpers/component-semantics.cjs');
for(const mode of modes){
  function create(definition,attrs={}){
    const c=load(mode).createComponentEngine().create(definition,'recovery',{attached:()=>true},attrs,{},()=>{},()=>{});
    c.setView({render:()=>({settled:true}),markChanges(){},destroy(){}});return c;
  }
  test(mode+': recovery omits parent properties while retaining local overrides',()=>{
    const item={title:'parent',previews:['书'.repeat(30000)]},definition={properties:{item:Object,value:Number},data:{local:0}};
    const c=create(definition,{item,value:7});
    assert.equal(JSON.stringify(c.recoveryState()),' {"local":0}'.trim());
    assert.equal(c.snapshot().item.title,'parent');assert.equal(c.snapshot().value,7);
    c.instance.setData({local:2,'item.title':'local'});
    const saved=c.recoveryState();assert.equal(saved.item.title,'local');assert.equal(saved.local,2);assert.equal(Object.hasOwn(saved,'value'),false);
    const next=create(definition,{item,value:7});next.restore(saved);
    assert.equal(next.snapshot().item.title,'local');assert.equal(next.instance.properties.item.title,'local');assert.equal(next.snapshot().value,7);
    c.destroy();next.destroy();
  });
  test(mode+': inherited values rebuild from parent bindings after attached mutates properties',()=>{
    const c=create({properties:{title:String},data:{local:1}},{title:'parent'}),saved=c.recoveryState();
    const next=create({properties:{title:String},data:{local:0},lifetimes:{attached(){this.setData({title:'new attachment'});}}},{title:'parent'});
    next.attach();assert.equal(next.snapshot().title,'new attachment');next.restore(saved);
    assert.equal(next.snapshot().title,'parent');assert.equal(next.instance.properties.title,'parent');assert.equal(next.snapshot().local,1);
    c.destroy();next.destroy();
  });
  test(mode+': recovery preserves pure and non-JSON private runtime state',()=>{
    const definition={properties:{title:String},data:{local:1},options:{pureDataPattern:/^_/},lifetimes:{created(){this.data._cache=new Map();this.data.privateCallback=()=>7;}}};
    const c=create(definition,{title:'parent'}),saved=c.recoveryState(),next=create(definition,{title:'parent'});
    const cache=next.instance.data._cache,callback=next.instance.data.privateCallback;next.restore(saved);
    assert.equal(next.instance.data._cache,cache);assert.equal(next.instance.data.privateCallback,callback);assert.equal(next.snapshot().title,'parent');
    assert.equal(Object.hasOwn(saved,'_cache'),false);assert.equal(Object.hasOwn(saved,'privateCallback'),false);
    c.destroy();next.destroy();
  });
}
