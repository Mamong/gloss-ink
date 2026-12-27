'use strict';
function createComponentViews(root, logicalEvents) {
 'use strict';
 const ownerClass=token=>{token=String(token??'');return /^data-v-[a-f0-9]{8,12}$/.test(token)?token:'data-v-'+(/^p[a-f0-9]{12}$/.test(token)?token.slice(1):token);};
 const replaceOwner=(value,scope)=>String(value||'').replaceAll('__NOW_OWNER__',ownerClass(scope)).replaceAll('data-v-data-v-','data-v-');
 const document=root.document,owners=new WeakMap(),processed=new WeakSet(),buttonKeys=new WeakMap();let guard;
 const parent=node=>node?.parentNode||node?.parentElement;
 const children=node=>Array.from(node?.childNodes||node?.children||[]);
 function physical(element){if(!element?.virtualRange)return [element];const list=children(parent(element.start)),first=list.indexOf(element.start),last=list.indexOf(element.end);return first>=0&&last>=first?list.slice(first,last+1):[element.start,element.end];}
 function range(){
  const stage=document.createDocumentFragment?.()||document.createElement('now-detached-range');
  const start=document.createComment('now:start'),end=document.createComment('now:end');stage.append(start,end);
  const value={virtualRange:true,start,end,stage,className:'',dataset:{},attrs:{},hidden:false,inert:false,
   get childNodes(){return physical(value).slice(1,-1);},get children(){return value.childNodes.filter(node=>node.nodeType===1||node.tagName);},get isConnected(){return !!start.isConnected;},get parentElement(){return start.parentElement;},get parentNode(){return parent(start);},
   insertBefore(node,reference){return parent(start).insertBefore(node,reference||end);},append(...nodes){for(const node of nodes)value.insertBefore(node,null);},contains(node){return physical(value).some(item=>item===node||item.contains?.(node));},remove(){for(const node of physical(value))node.remove();},getRootNode(){return start.getRootNode?.()||document;}
  };return value;
 }
 function move(element,target,reference){const nodes=physical(element);if(nodes.includes(reference))return;for(const node of nodes)target.insertBefore(node,reference);}
 function after(target,element){const nodes=physical(element),list=children(target);return list[list.indexOf(nodes.at(-1))+1]||null;}
 function markProjection(node,token,enabled){for(const element of physical(node.element)){if(!element?.setAttribute)continue;const tokens=new Set((element.getAttribute('data-weapp-projection')||'').split(/\s+/).filter(Boolean));if(enabled)tokens.add(token);else tokens.delete(token);if(tokens.size)element.setAttribute('data-weapp-projection',[...tokens].join(' '));else element.removeAttribute('data-weapp-projection');}}
 // A native-host projection can include the compiler's :where(.weapp-…) filter.
 function css(value,id,virtual=false,scope=id){value=replaceOwner(value,scope);if(virtual)value=value.replace(/::slotted\(((?:[^()]|:where\(\.weapp-[\w-]+\))+)\)/g,(_whole,selector)=>selector+'[data-weapp-projection~="'+id+'"]');return value;}
 const sheets=new Map(),targets=new WeakMap();
 function adoptedStyle(target,text){
  if(!text||typeof root.CSSStyleSheet!=='function'||!Array.isArray(target.adoptedStyleSheets))return null;
  let entry=sheets.get(text);
  if(!entry){try{const sheet=new root.CSSStyleSheet();sheet.replaceSync(text);entry={sheet,references:0};}catch(_){return null;}sheets.set(text,entry);}
  let counts=targets.get(target);if(!counts){counts=new Map();targets.set(target,counts);}
  const previous=counts.get(entry.sheet)||0;
  try{if(!previous)target.adoptedStyleSheets=[...target.adoptedStyleSheets,entry.sheet];}catch(_){if(!entry.references)sheets.delete(text);return null;}
  counts.set(entry.sheet,previous+1);entry.references++;let removed=false;
  return{get textContent(){return text;},remove(){if(removed)return;removed=true;const count=counts.get(entry.sheet)-1;if(count)counts.set(entry.sheet,count);else{counts.delete(entry.sheet);target.adoptedStyleSheets=target.adoptedStyleSheets.filter(sheet=>sheet!==entry.sheet);}if(!--entry.references)sheets.delete(text);}};
 }
 const inlineStyles=new WeakMap();
 function appendStyle(target,text){const element=document.createElement('style');element.nonce=document.querySelector?.('style[nonce]')?.nonce||document.querySelector?.('script[nonce]')?.nonce||'';element.textContent=text;target.append(element);return element;}
 function style(target,value,id,virtual=false,scope=id){
  const text=css(value,id,virtual,scope),shared=adoptedStyle(target,text);
  if(shared)return shared;
  // Virtual hosts share the enclosing style target (usually document.head,
  // which cannot adopt sheets). Empty placeholders are per-instance and mutable.
  if(!virtual||!text)return appendStyle(target,text);
  let entries=inlineStyles.get(target);if(!entries){entries=new Map();inlineStyles.set(target,entries);}
  let entry=entries.get(text);if(!entry){entry={element:appendStyle(target,text),references:0};entries.set(text,entry);}
  entry.references++;
  let removed=false;
  return {get textContent(){return text;},remove(){if(removed)return;removed=true;if(!--entry.references){entry.element.remove();entries.delete(text);}}};
 }
 // Shared rules have component-type scopes, not instance scopes. Keep one
 // ordered, reference-counted collection per style root; two virtual instances
 // (including instances on retained pages) must not install the same rule twice.
 const sharedStyles=new WeakMap();
 function sharedStyle(target,id,scope){
  let entry=sharedStyles.get(target);
  if(!entry){entry={element:appendStyle(target,''),leases:new Map()};sharedStyles.set(target,entry);}
  const lease={};entry.leases.set(lease,[]);let removed=false;
  function update(){
   // Retain the final occurrence, not the first insertion into a refcount map.
   // A newly registered source can change the cascade from A,B to B,A.
   const rules=[...entry.leases.values()].flat();
   const text=[...new Set(rules.reverse())].reverse().join('\n');
   if(entry.element.textContent!==text)entry.element.textContent=text;
  }
  return {setRules(rules){if(removed)return;entry.leases.set(lease,rules.map(rule=>css(rule,id,true,scope)));update();},remove(){if(removed)return;removed=true;entry.leases.delete(lease);if(!entry.leases.size){entry.element.remove();sharedStyles.delete(target);}else update();}};
 }
 // Preserve source ownership when importing shared component styles. A
 // component already has its own stylesheet and must not import it again.
 // Keep the final occurrence of equal exports to preserve the cascade.
 function styleDomain(config,route){return config.styleDomains?.[route]||'@app';}
 // Selection uses the stylesheet order, never WXML attribute/token order.
 // An explicitly forwarded external class retains the inherited definition.
 function selectExternalRules(own,inherited,names){
  if(!names.length)return [];
  if(!inherited.length){const selected=new Set(names);return own.filter(([name])=>name!==null&&selected.has(name));}
  const forwarded=new Set(inherited.map(([name])=>name)),selected=new Set(names);
  return [...own.filter(([name])=>!forwarded.has(name)),...inherited].filter(([name])=>name!==null&&selected.has(name));
 }
 function ruleTexts(rules){return rules.map(([,css])=>css);}
 function uniqueRules(rules){return [...new Set([...rules].reverse())].reverse();}
 function sharedRules(config,exclude,route=exclude){
  const sources=config.sharedStyleSources || Object.keys(config.componentOptions||{});
  const own=new Set(ruleTexts(config.externalStyleRules[exclude]||[]));
  const domain=styleDomain(config,route);
  const rules=sources.filter(source=>source!==exclude&&styleDomain(config,source)===domain&&config.componentOptions?.[source]?.styleIsolation==='shared').flatMap(source=>ruleTexts(config.externalStyleRules[source]||[])).filter(rule=>!own.has(rule));
  return uniqueRules(rules);
 }
 const ancestors=(...args)=>logicalEvents.path(...args);
 const key=binding=>logicalEvents.key(binding);
 function activateButton(element,event){
  if (event.isTrusted !== true || buttonKeys.has(element)) return;
  buttonKeys.set(element,event);
  try { element.click(); } finally { buttonKeys.delete(element); }
 }
 function route(source,name,detail,settings={},original={},activation=original){
  const continued=logicalEvents.route(source,name,detail,settings,original);
  if(continued&&!original.defaultPrevented){if(name==='tap'&&source.tag==='button'&&source.attrs['open-type']==='share')source.eventView.special(source,'@share',original);if(name==='tap'&&source.tag==='button'&&source.attrs['open-type']==='send'&&activation.isTrusted===true)source.eventView.special(source,'@send',activation);if(name==='tap'&&source.tag==='navigator')source.eventView.special(source,'@navigate',original);if(name==='tap'){const functional=ancestors(source).find(node=>node.tag==='functional-page-navigator');if(functional&&(!guard||guard(functional,original)))functional.eventView.special(functional,'@functional',original);}}
  return continued;
 }
 function native(event){if(processed.has(event))return;processed.add(event);let element=event.composedPath?.()[0]||event.target;while(element&&!owners.has(element))element=element.parentElement||element.host;const source=owners.get(element);if(!source||!source.eventView.live()||guard&&!guard(source,event))return;
  const type=event.type.startsWith('weapp:')?event.type.slice(6):({click:'tap',keydown:'confirm',input:source.tag==='slider'?'changing':'input'}[event.type]||event.type);
  if(type==='confirm'&&source.tag==='textarea'&&['return','enter'].includes(source.attrs['confirm-type']??'return'))return;
  if(event.type==='keydown'&&source.tag==='functional-page-navigator'&&['Enter',' '].includes(event.key)){event.preventDefault?.();if(!event.repeat)source.eventView.special(source,'@functional',event);return;}
  if(type==='confirm'&&event.key!=='Enter'){if(source.tag==='navigator'&&event.key===' '){event.preventDefault?.();source.eventView.special(source,'@navigate',event);}return;}
  const detail=event.type.startsWith('weapp:')?event.detail:source.eventView.detail(source,event,type);
  // Consume the original key event before user handlers can trigger another click.
  const activation = type === 'tap' ? buttonKeys.get(source.element) : undefined;
  if (activation) buttonKeys.delete(source.element);
  route(source,type,detail,{bubbles:true,composed:true,capturePhase:true},event,activation);
  if(event.type==='keydown'&&source.tag==='navigator'&&event.key==='Enter'&&!event.defaultPrevented){event.preventDefault?.();source.eventView.special(source,'@navigate',event);}
 }
 function bind(element,node){owners.set(element,node);if(element.virtualRange||element.__nowLogicalEvents)return;element.__nowLogicalEvents=true;
  for(const type of ['click','input','change','focus','blur','keydown','touchstart','touchmove','touchend','touchcancel','touchforcechange','submit','reset','load','error',...(node.tag==='video'?['play','pause','ended','timeupdate','loadedmetadata','waiting','progress','seeking','seeked','durationchange','fullscreenchange']:[]),...(node.tag==='map'?['markertap','callouttap','controltap','regionchange','poitap','labeltap','anchorpointtap','updated']:[])])element.addEventListener(type,native);
  for(const binding of node.events||[])element.addEventListener('weapp:'+binding.name,native);
 }
 return {range,physical,move,after,markProjection,css,style,sharedStyle,sharedRules,styleDomain,selectExternalRules,ruleTexts,uniqueRules,bind,route,activateButton,path:ancestors,key,setGuard(value){guard=value;}};
}

module.exports = createComponentViews;
