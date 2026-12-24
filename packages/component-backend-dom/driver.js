const createRpxUnits = require('./rpx');
'use strict';
function createDomBackend(environment) {
  'use strict';
  const rpxUnits = createRpxUnits();
  const ownerClass = token => { token=String(token); return /^data-v-[a-f0-9]{8,12}$/.test(token) ? token : 'data-v-' + (/^p[a-f0-9]{12}$/.test(token) ? token.slice(1) : token); };
  const ownerClasses = value => String(value ?? '').trim().split(/\s+/).filter(Boolean).map(ownerClass);
  const {root,Error:ErrorType=Error,trackCommit,config,customEvents,viewProtocol,instances,visual,metrics}=environment;
  let formScope=0,nextView=0;
  const accessibility=config.accessibility?.(root,{Error:ErrorType});
  const eventTools=config.componentViews(root,config.logicalEvents()),componentTools=config.advancedComponents?eventTools:null;
  const interactions=config.interactions(root,{Error:ErrorType,path:eventTools.path,emit(node,name,detail,original){let handled=false;eventTools.route(node,name,detail,{bubbles:true,composed:true,capturePhase:true,onHandle(){handled=true;}},original);return handled;}});
  eventTools.setGuard((node,event)=>interactions.live(node)&&!accessibility?.handled(event));
  function drive(iterator) {
    function step(method, value) {
      for (;;) {
        const result = iterator[method](value);
        if (result.done) return result.value;
        if (result.value && typeof result.value.then === 'function') return Promise.resolve(result.value).then(value => step('next', value), error => step('throw', error));
        method = 'next'; value = result.value;
      }
    }
    return step('next');
  }

  // One observer per view realm; only nearby images enter the shared network queue.
  const lazyImages=new Map();let lazyObserver;
  function forgetImage(element){if(!lazyImages.has(element))return;lazyObserver?.unobserve(element);lazyImages.delete(element);if(!lazyImages.size){lazyObserver?.disconnect();lazyObserver=null;}}
  function deferImage(element,source,ready){
    if(typeof root.IntersectionObserver!=='function')return false;
    const existing=lazyImages.get(element);if(existing?.source===source)return !existing.ready;
    if(!lazyObserver)lazyObserver=new root.IntersectionObserver(entries=>{for(const entry of entries){const image=lazyImages.get(entry.target);if(!image||!entry.isIntersecting||image.ready)continue;image.ready=true;lazyObserver.unobserve(entry.target);image.render();}},{rootMargin:'200px'});
    lazyImages.set(element,{source,ready:false,render:ready});lazyObserver.observe(element);return true;
  }
  // Compiled templates use stateless readers. Keep immutable WXS modules warm per
  // factory, within this backend only (including across component remounts).
  const wxsTemplates = new WeakMap();
  const string = value => value === null || value === undefined ? '' : String(value);
  function read(value, key) { return value !== null && value !== undefined && Object.hasOwn(Object(value), key) ? Object(value)[key] : undefined; }
  function lookup(scope, key) { for (; scope; scope = Object.getPrototypeOf(scope)) if (Object.hasOwn(scope, key)) return scope[key]; }
  function templateFor(route) {
    const factory = config.templates[route];
    let template = wxsTemplates.get(factory);
    if (!template) {
      template = factory(lookup, read, string, config.wxsRuntime);
      if (template.wxs) wxsTemplates.set(factory, template);
    }
    return template;
  }
  function createAppAncestorContext(page, {owner, classes}) {
    const ownerMarker=ownerClass(owner), ids=new Map(classes.map((name,id)=>[name,id]));
    const hosts=new Set(), pending=new Set();
    const composedParent=node=>node.parentElement||node.getRootNode?.().host;
    let dirty=false;
    function sync(){
      // A newly rendered branch may be staged until its parent commits. Only
      // recheck new hosts then; ordinary child renders never rescan the page.
      const candidates=dirty?hosts:pending;
      dirty=false;
      for(const host of candidates){
        const matches=new Set();
        let node=composedParent(host);
        for(;node&&node!==page;node=composedParent(node)){
          if(node.classList?.contains(ownerMarker))for(const name of node.classList){
            if(ids.has(name))matches.add(ids.get(name));
          }
        }
        if(node===page)pending.delete(host);else pending.add(host);
        const value=node===page?[...matches].sort((a,b)=>a-b).join(' '):'';
        const name='data-now-wxss-ancestors';
        if(value){if(host.getAttribute(name)!==value)host.setAttribute(name,value);}
        else if(host.hasAttribute(name))host.removeAttribute(name);
      }
    }
    return {
      register(host){hosts.add(host);pending.add(host);return ()=>{hosts.delete(host);pending.delete(host);};},
      moved(){if(hosts.size)dirty=true;},
      classChanged(element,before){
        if(dirty||!hosts.size||before===element.className||!element.classList?.contains(ownerMarker))return;
        const old=new Set(String(before||'').split(/\s+/));
        dirty=[...old].some(name=>ids.has(name)&&!element.classList.contains(name))||
          [...element.classList].some(name=>ids.has(name)&&!old.has(name));
      },
      sync
    };
  }
  function createView(instanceId, route, placement) {
  const document = root.document, mount = placement?.mount || document.createElement('section');
  if (!placement) {
    mount.className = ownerClasses([config.styleTokens[route],config.appStyleOwners?.[route]].filter(Boolean).join(' ')).join(' '); mount.setAttribute('is', route);
    document.getElementById('weapp-root').append(mount); visual.attachPage(instanceId,mount);
  }
  const releasePageStyle=!placement&&config.pageResources?config.pageResources.acquire(config.pageEntries[route]):null;
  const usingMap={...config.usingComponents[route],...placement?.generics};
  const lazyState=placement?.lazyState||{ready:new Set(),failed:new Set(),jobs:new Map(),views:new Set(),closed:false};
  const pendingLazy=new Map();
  function placeholderNodes(nodes){
    return nodes.map(node=>{
      const fallback=config.componentPlaceholders?.[route]?.[node.tag],source=usingMap[node.tag];
      const children=placeholderNodes(node.children||[]);
      if(!fallback||!source||lazyState.ready.has(source))return {...node,children};
      if(!lazyState.failed.has(source))pendingLazy.set(source,()=>request('component.inject',{source}));
      return {...node,tag:fallback,identity:node.identity+'/placeholder:'+source,children};
    });
  }
  function injectAfterCommit(receipt){
    if(!pendingLazy.size)return;
    const entries=[...pendingLazy];pendingLazy.clear();
    const work=Promise.resolve(receipt.done).then(()=>Promise.resolve()).then(()=>{
      if(disposed||lazyState.closed)return;
      return Promise.all(entries.map(([source,inject])=>{
        if(lazyState.ready.has(source)||lazyState.failed.has(source))return;
        if(lazyState.jobs.has(source))return lazyState.jobs.get(source);
        const job=Promise.resolve().then(()=>{if(disposed||lazyState.closed)return;return inject();}).then(result=>{
          if(disposed||lazyState.closed||!result)return;
          if(result.ok===false){lazyState.failed.add(source);return;}
          lazyState.ready.add(source);for(const invalidate of [...lazyState.views])invalidate();
        },error=>{if(!disposed&&!lazyState.closed)lazyState.failed.add(source);throw error;}).finally(()=>lazyState.jobs.delete(source));
        lazyState.jobs.set(source,job);return job;
      }));
    });
    trackCommit?.(work);work.catch(()=>{});
  }

  const virtual=!!placement?.virtual,pageRoute=placement?.pageRoute||route,styleRoot=placement?.styleRoot||document.head||document.body,ownedStyles=[];
  const scopeId = config.componentOptions?.[route]?.scopeId || config.styleTokens[route];
  const appTypesInShadow = placement?.appTypesInShadow === true;
  const ancestorContext=placement?placement.ancestorContext:
    config.appAncestorContexts?.[route]&&createAppAncestorContext(mount,config.appAncestorContexts[route]);
  const releaseAncestorHost=placement&&!virtual&&ancestorContext?ancestorContext.register(styleRoot.host):null;
  function componentStyleText(id,isVirtual) {
    if (!isVirtual) return config.componentStyles[id];
    const own = config.componentScopedStyles[id];
    const appTypes = config.appVirtualTypeStyles?.[pageRoute];
    if (!appTypes || appTypesInShadow || eventTools.styleDomain(config,id)!=='@app' ||
      (config.componentOptions?.[id]?.styleIsolation || 'isolated')!=='isolated') return own;
    return own ? appTypes+'\n'+own : appTypes;
  }

  const receivesSharedStyles = !!placement && (config.componentOptions?.[route]?.styleIsolation || 'isolated') !== 'isolated';
  // A virtual component in the page's document can use the already mounted
  // page stylesheet. Recompiling its rules under the component scope for each
  // instance duplicates CSS and loses selectors other than simple classes.
  const samePageDomain = eventTools.styleDomain(config,route)===eventTools.styleDomain(config,pageRoute);
  const sharesPageOwner = virtual && receivesSharedStyles && samePageDomain && styleRoot === (document.head || document.body);
  const nodeOwners=[scopeId,...(sharesPageOwner?[config.styleTokens[pageRoute]]:[]),...(!placement||sharesPageOwner?[config.appStyleOwners?.[pageRoute]]:[])].filter(Boolean).join(' ');
  let sharedPageStyle,sharedPageText;
  function refreshSharedStyles(){
    if(!componentTools||disposed)return;
    if(!placement){const shared=componentTools.sharedRules(config,undefined,route).join('\n');if(shared===sharedPageText)return;sharedPageText=shared;sharedPageStyle?.remove();sharedPageStyle=shared?componentTools.style(styleRoot,shared,config.styleTokens[route]):null;}
    else if(placement.sharedStyle && receivesSharedStyles && !sharesPageOwner){
      // A page-owned virtual component already sees the page's shared exports.
      // Only a separate shadow root needs imports; omit its own export.
      const rules=[...(samePageDomain?componentTools.ruleTexts(config.externalStyleRules[pageRoute]||[]):[]),...componentTools.sharedRules(config,route)];
      const unique=componentTools.uniqueRules(rules);
      if(virtual)placement.sharedStyle.setRules(unique);
      else placement.sharedStyle.textContent=componentTools.css(unique.join('\n'),instanceId,virtual,scopeId);
    }
  }

  const queryTools=config.selectorQuery();
  const components = new Map(), pendingRoots = new Set(), viewElements = new Map();
  let renderRoots = new Set(), renderedData = {}, childCommits = [], incompleteTree = [];
  let activeRenderRevision;
  let desiredVisibility=!!placement?.visible;
  let externalClasses = {}, inheritedRules = [],projectedNodes=[],slotNodes=new Map();
  const request=(method,value)=>instances.request({version:1,ownerId:instanceId,method,...(value===undefined?{}:{value})});
  let treeRevision=0,pendingRelationMoves=[],confirmedTree=null;
  const elements = new WeakMap();
  // Native controls need physical visibility, not the logical event path's
  // receiver bit. A component can be created while its already-visible page
  // is being shown, so the ancestor receiver may commit one render later even
  // though the DOM is connected and not hidden. Keep lifecycle gating here via
  // the backend's intended visibility plus the actual DOM ancestor state.
  function physicallyLive(element){
    if(!element?.isConnected)return false;
    for(let current=element;current;current=current.parentElement||current.getRootNode?.().host||current.host){
      if(current.hidden===true||current.inert===true||current.style?.display==='none'||current.style?.visibility==='hidden')return false;
    }
    return true;
  }
  const webViewControls=config.webViewRuntime?.(root,{Error:ErrorType,request});
  const cameraControls=config.cameraRuntime?.(root,{Error:ErrorType,live:element=>!disposed&&desiredVisibility&&!mount.hidden&&!mount.inert&&physicallyLive(element),host:(method,value)=>request('camera.host',{method,value}),emit:emitNative});
  const findControl=(tag,id)=>[...viewElements.values()].find(element=>{const node=elements.get(element);return node?.tag===tag&&String(node.attrs?.id||'')===String(id)&&element.isConnected;});
  const videoControls=config.videoRuntime?.(root,{Error:ErrorType,find:id=>findControl('video',id),live:element=>interactions.live(elements.get(element))});
  const mapControls=config.mapRuntime?.(root,{Error:ErrorType,find:id=>findControl('map',id),node:element=>elements.get(element),live:element=>interactions.live(elements.get(element)),emit:emitNative});
  function controlMissing(name){throw new ErrorType(name+' 组件控制器未配置',{code:'UNKNOWN_METHOD'});}
  const video=(method,value)=>videoControls?videoControls.execute(method,value):controlMissing('video');
  const map=(method,value)=>mapControls?mapControls.execute(method,value):controlMissing('map');
  const pickerControls=config.pickerRuntime?.(root,{regionData:config.regionData,Error:ErrorType,live:()=>!disposed&&!mount.hidden&&!mount.inert&&port.receiver.isVisible(),emit:emitNative,report:error=>{if(typeof root.reportError==='function')root.reportError(error);else root.setTimeout(()=>{throw error;},0);}});
  const forms = config.formRuntime(root, ErrorType, {picker:pickerControls,changed:()=>textInputs.flush(),scope: ++formScope, mount, live: () => !disposed, node: element => elements.get(element), component:element=>{const component=components.get(element);return component?request('field.read',{id:component.instanceId}):null;},resetField:(id,value)=>request('field.reset',{id,value})});
  let previous = [], scheduled = false, disposed = false, callbacks = [], scroll = [0, 0], dirty = false;
  let acknowledgedData;
  const a11y=accessibility?.scope({live:()=>!disposed&&!mount.hidden&&!mount.inert&&port.receiver.isVisible(),activate(element,event){const node=elements.get(element);if(node&&interactions.live(node))eventTools.route(node,'tap',{}, {bubbles:true,composed:true,capturePhase:true},event);}});
  const remoteImages=new Map();
  const virtualLists=config.virtualList?.(root,{invalidate:()=>{if(!disposed)schedule();}});
  const backToTop=config.backToTop?.(root);
  const nativeControls=config.nativeComponents?.(root,{backToTop,Error:ErrorType,live:()=>!disposed&&desiredVisibility&&!mount.hidden&&!mount.inert,emit:emitNative,asset,find:id=>[...viewElements.values()].find(element=>!element.virtualRange&&(element.id===id||element.getAttribute?.('id')===id)),imageStatus:url=>{const entry=remoteImages.get(url);if(!entry)return{pending:true};if(entry.error)return{error:entry.error};if(entry.data)return{ready:true};return{pending:true};}});
  const interactiveControls=config.interactiveComponents?.(root,{Error:ErrorType,style,classes:classNames,live:()=>!disposed&&desiredVisibility&&!mount.hidden&&!mount.inert,emit:emitNative});
  const layerControls=config.layerComponents?.(root,{scope:instanceId,Error:ErrorType,page:placement?.pageMount||mount,styleRoot,style,live:()=>!disposed&&desiredVisibility&&!mount.hidden&&!mount.inert,emit:emitNative,theme:()=>renderedData.theme});
  const editorControls=config.editorRuntime?.(root,{Error:ErrorType,scope:instanceId,live:()=>!disposed&&!mount.hidden&&!mount.inert&&port.receiver.isVisible(),emit:emitNative,asset,createContext:execute=>queryTools.editorContext(execute,error=>{if(root.reportError)root.reportError(error);else root.setTimeout(()=>{throw error;},0);})});
  const keyboardAccessories=config.keyboardAccessory?.(root,{Error:ErrorType,mount,live:node=>!disposed&&!mount.hidden&&!mount.inert&&port.receiver.isVisible()&&interactions.live(node),layout:()=>textInputs.keyboard()});
  const textInputs=config.textInput(root,{Error:ErrorType,scope:instanceId,styleRoot,style,classes:classNames,accessoryHeight:element=>keyboardAccessories?.height(element)||0,live:node=>interactions.live(node),emit:emitNative,invalidate:node=>port.receiver.invalidateInput(node.viewNodeId),height:node=>{const match=/(?:^|;)\s*height\s*:\s*([^;]+)/i.exec(style(node.attrs.style,node.origin));return match?match[1]:'';}});
  const pageMeta=placement?undefined:config.pageMeta?.(root,{mount,Error:ErrorType,style,emit:emitNative,send:value=>request('page.meta',value),live:()=>!disposed&&!mount.hidden&&!mount.inert&&port.receiver.isVisible()});
  const projection=config.projectionPlanner();
  const builtins=config.builtinComponents(root,{functionalPage:value=>request('functional.open',value),Error:ErrorType,textInputs,style,classNames,string,asset,remoteImages,deferImage,schedule,live:()=>!disposed,node:element=>elements.get(element),interactive:node=>interactions.live(node),emit:emitNative,activateButton:eventTools.activateButton,canvasTransfer:environment.canvasTransfer,accessibility,owner:nodeOwners});
  const attributes=builtins.attributes;
  const template = templateFor(route);
  function normalizedPath(path) {
    const output = [];
    for (const part of path.split('/')) { if (!part || part === '.') continue; if (part === '..') { if (!output.length) return null; output.pop(); } else output.push(part); }
    return output.join('/');
  }
  // Resource references are loaded by the browser, not by a request/file API.
  function remoteImage(url){
    let parsed;
    try{const URLType=typeof root.URL==='function'?root.URL:URL;parsed=new URLType(url);}catch(_){throw new Error('远程媒体资源地址无效');}
    const host=parsed.hostname;
    if(parsed.protocol!=='https:'||parsed.username||parsed.password||url.length>8192||!host.includes('.')||/^[\d.]+$/.test(host)||host.includes(':')||/(?:^|\.)(?:localhost|local|internal)$/.test(host))throw new Error('远程媒体资源需要公开HTTPS域名地址');
    return root.__nowPreloadedImageResources?.get(parsed.href)||parsed.href;
  }
  function asset(value,from=route) {
    const url = string(value); if(/^https:\/\//i.test(url))return remoteImage(url); if(/^(?:nowfile|nowsaved):\/\/[0-9a-f]{48}$/.test(url))return root.__nowImageResources?.get(url)||''; if (/^blob:/i.test(url)) return url; if (!url || url.startsWith('data:')) return url;
    if (/^(?:[a-z]+:|\/\/)/i.test(url)) throw new Error('不支持外部图片：' + url);
    const pluginRoot=(config.pluginRoots||[]).find(directory=>from.startsWith(directory+'/'));
    const name = normalizedPath(url.startsWith('/') ? (pluginRoot?pluginRoot+'/':'')+url.slice(1) : from.slice(0,from.lastIndexOf('/')+1)+url);
    if (!name || !Object.hasOwn(config.assets, name)) throw new Error('图片不在导入资源中：' + url);
    return config.assets[name];
  }
  function canvasImageSource(value){
    if(typeof value!=='string'||!value)return value;
    if(/^(?:data:|blob:|https?:)/i.test(value))return value;
    if(/^(?:nowfile|nowsaved):\/\//.test(value)){
      const resources=root.__nowImageResources;
      if(!resources)throw new ErrorType('当前环境不支持画布文件图片',{code:'UNKNOWN_METHOD'});
      const ready=resources.get(value);if(ready)return ready;
      const failure=resources.error(value);if(failure)throw new ErrorType(failure.message,{code:failure.code||'IMAGE_UNSUPPORTED'});
      return new Promise((resolve,reject)=>{const timer=root.setTimeout(()=>{off();reject(new ErrorType('画布图片加载超时',{code:'API_TIMEOUT'}));},10000);const off=resources.subscribe(()=>{const url=resources.get(value);if(url){root.clearTimeout(timer);off();resolve(url);return;}const error=resources.error(value);if(error){root.clearTimeout(timer);off();reject(new ErrorType(error.message,{code:error.code||'IMAGE_UNSUPPORTED'}));}});});
    }
    try{return asset(value);}catch(error){throw new ErrorType(error.message,{code:'INVALID_ARGUMENT'});}
  }
  function style(value,from=route) {
    let source = string(value).replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (whole, quoted, single, plain) => 'url("' + asset(quoted ?? single ?? plain.trim(),from) + '")');
    let result = '', quote = null;
    for (let index = 0; index < source.length;) {
      const character = source[index];
      if (quote) { result += character; index++; if (character === '\\') result += source[index++] || ''; else if (character === quote) quote = null; continue; }
      if (character === '"' || character === "'") { quote = character; result += character; index++; continue; }
      const match = /^(-?(?:\d+(?:\.\d*)?|\.\d+))rpx\b/i.exec(source.slice(index));
      if (match) { result += rpxUnits.css(Number(match[1])); index += match[0].length; }
      else { result += character; index++; }
    }
    return rpxUnits.rewrite(result);
  }
  const reconciler=config.childReconciler();
  const evaluator=config.templateEvaluator(template,{element(node,{attrs,scope,path,forced}){
    if(placement&&['page-meta','navigation-bar'].includes(node.tag))throw new ErrorType('页面配置节点只能用于页面根',{code:'INVALID_ARGUMENT'});
    // Keep the matched block box; an excluded subtree still follows the existing removal lifecycle.
    if(node.tag==='match-media')return config.matchMedia(attrs,root.innerWidth??document.documentElement?.clientWidth??0,root.innerHeight??document.documentElement?.clientHeight??0,ErrorType)?{}:{skip:true};
    const loop=node.tag==='scroll-view'&&attrs.type==='list'&&attrs['scroll-y']&&node.nodes.length===1&&node.nodes[0].kind==='for'?node.nodes[0]:null;
    if(!loop||!virtualLists)return;
    const items=loop.value(scope);if(!Array.isArray(items))return;
    const range=virtualLists.range(path,items.length,attrs,target=>items.findIndex((item,index)=>{const nested=Object.create(scope);nested[loop.item]=item;nested[loop.index]=index;return loop.nodes.some(child=>child.attrs?.id?.(nested)===target);}),forced);
    if(!range)return;
    const spacer=(part,height)=>({tag:'view',origin:node.origin,identity:path+'/virtual-'+part,attrs:{style:'height:'+height+'px;flex-shrink:0;pointer-events:none','aria-hidden':'true','data-now-virtual-spacer':part},dataset:{nowVirtualSpacer:part},events:[],children:[],forced:[],virtualSpacer:true});
    return {range,before:[spacer('top',range.top)],after:[spacer('bottom',range.bottom)],metadata:{virtualList:path}};
  }});
  const port = viewProtocol.connect({id:'v'+(++nextView),route,kind:placement?'component':'page',...(placement?.parentId?{parentId:placement.parentId}:{}),data:request('data'),visible:desiredVisibility,
    setTimeout:root.setTimeout.bind(root),clearTimeout:root.clearTimeout.bind(root),
    render(value,forced,settings){
      renderedData=value;renderRoots=new Set(forced);
      return drive((function*(){
        activeRenderRevision = settings.revision;
        try {
          if(settings.reset){
            yield* dropRenderTrees(true);
            pendingRelationMoves=[];
          }
          const result = yield* renderDOM();
          return result?.then ? yield result : result;
        } finally {
          activeRenderRevision = undefined;
        }
      })());
    },
    result(nodeId,value){const element=viewElements.get(nodeId);if(element?.isConnected)textInputs.result(element,value);},
    invoke:(binding,event)=>request('event',{binding,event}),
    onError(error){throw error;}
  });
  instances.connect(instanceId,{query,renderProgress(){
      if (activeRenderRevision !== undefined) port.logic.renderProgress(activeRenderRevision);
    },camera:(method,value)=>cameraControls.execute(method,value),video:(method,value)=>video(method,value),map:(method,value)=>map(method,value),mount:()=>mount,
    render:()=>render(),markChanges:value=>markChanges(value),destroy:()=>destroy(),
    dispatch(value){const element=viewElements.get(value.nodeId);if(!element||disposed)return;eventTools.route(elements.get(element),value.name,value.detail,value.settings);}
  });
  const eventView={classes:classNames,parent:()=>placement?.eventParent?.(),live:()=>!disposed&&!mount.hidden&&!mount.inert&&port.receiver.isVisible(),
    send(node,binding,detail,target,original){if(binding.name==='change'&&original.type==='change'&&['checkbox-group','radio-group'].includes(node.tag))detail=forms.detail(node,original);const touches=items=>Array.from(items||[],item=>Object.fromEntries(Object.entries({identifier:item.identifier,pageX:item.pageX,pageY:item.pageY,clientX:item.clientX,clientY:item.clientY,x:item.clientX,y:item.clientY,force:item.force||0}).filter(([,value])=>value!==undefined)));port.receiver.event(node.viewNodeId,eventTools.key(binding),{targetNodeId:target.viewNodeId,detail,timeStamp:original.timeStamp,touches:touches(original.touches),changedTouches:touches(original.changedTouches)});},
    special(node,key,original){if(key==='@functional'){builtins.activate?.(node.element,node);return;}if(key==='@share'||key==='@send'){root.document.dispatchEvent(new root.CustomEvent(key==='@send'?'now-app-send':'now-app-share',{detail:{target:{id:string(node.attrs.id),dataset:node.dataset},...(key==='@send'?{activation:original}:{})}}));return;}port.receiver.event(node.viewNodeId,key,{targetNodeId:node.viewNodeId,detail:{},timeStamp:original.timeStamp});},
    detail(node,original,name){const element=node.element;if(forms.detail(node,original))return forms.detail(node,original);if(['input','confirm','focus','blur'].includes(name))return{value:element.value,cursor:element.selectionStart??string(element.value).length,...(name==='focus'?{height:Number(root.__nowNativeEnvironment?.keyboardHeight)||0}:{})};if(name==='change')return{value:['switch','checkbox','radio'].includes(node.tag)?element.checked:element.value};if(node.tag==='image'&&name==='load')return{width:element.naturalWidth||0,height:element.naturalHeight||0};if(node.tag==='image'&&name==='error')return{errMsg:original.detail?.errMsg||'image:fail unable to load'};if(node.tag==='video')return videoControls?.detail(element,name)||{};if(name==='tap')return{x:original.clientX||0,y:original.clientY||0};return{};}
  };
  function emitNative(element,name,detail){if(disposed)return;const node=elements.get(element);if(!node||!interactions.live(node))return;eventTools.route(node,name,detail,{bubbles:false,composed:false,capturePhase:false});}
  function bind(element,node){
    const bindings=node.events.map(event=>({key:eventTools.key(event),name:event.name,handler:event.handler}));

    if(node.tag==='navigator')bindings.push({key:'@navigate',name:'tap',handler:'@navigate',args:Object.fromEntries(Object.entries(node.attrs).filter(([,value])=>value!==undefined))});
    port.receiver.bind(node.viewNodeId,{id:string(node.attrs.id),dataset:node.dataset},bindings);
    eventTools.bind(element,node);
  }
  function create(node) {
    if(componentTools&&(virtual&&node.tag==='slot'||config.componentOptions?.[usingMap[node.tag]]?.virtualHost))return componentTools.range();
    if (node.tag === '#text') return document.createTextNode(node.text);
    const tag = builtins.nodeName(node.tag,Object.hasOwn(usingMap,node.tag));
    // Unknown WXML tags must fail loudly: createElement(undefined) throws an opaque toUpperCase error later.
    if(!tag)throw new ErrorType('尚未支持的组件 '+node.tag,{code:'VIEW_RENDER'});
    const element = document.createElement(tag);
    builtins.create(element,node);
    interactions.create(element,node,instanceId);
    webViewControls?.create(element,node.tag);cameraControls?.create(element,node.tag);keyboardAccessories?.create(element,node.tag);editorControls?.create(element,node.tag);textInputs.create(element,node);forms.create(element,node.tag);pickerControls?.create(element,node.tag);nativeControls?.create(element,node.tag);interactiveControls?.create(element,node.tag);layerControls?.create(element,node.tag);
    builtins.created(element,node);
    return element;
  }
  function* patch(element, old, next) {
    if (next.tag === '#text') { if (old?.text !== next.text) element.nodeValue = next.text; return; }
    const oldClass=ancestorContext&&element.className;
    next.eventView=eventView;elements.set(element, next); attributes(element, old?.attrs, next);
    ancestorContext?.classChanged(element,oldClass);
    a11y?.patch(element,next); bind(element, next);interactions.patch(element,next);textInputs.patch(element,next,old);
    if(next.tag==='web-view'){const pending=webViewControls.patch(element,next);if(pending?.then)yield pending;return;}
    if(next.tag==='camera'){cameraControls.patch(element,next);return;}
    if(next.tag==='video'){return;}
    if(next.tag==='map'){if(!mapControls)controlMissing('map');mapControls.patch(element,next);return;}
    if (next.tag!=='movable-view'&&!element.virtualRange&&(Object.hasOwn(next.attrs, 'animation') || old?.attrs && Object.hasOwn(old.attrs, 'animation'))) visual.applyAnimation(instanceId,element,next.attrs.animation);
    const map = usingMap;
    if (Object.hasOwn(map, next.tag)) {
      let record = components.get(element);
      if (!record) {
        const id = map[next.tag];
        const attrs=Object.fromEntries(Object.entries(next.attrs).filter(([,value])=>value!==undefined));
        const descriptor=yield request('component.create',{source:id,nodeId:next.viewNodeId,key:next.identity,attrs,dataset:next.dataset});
        const isVirtual=!!descriptor.options?.virtualHost;if(isVirtual!==!!element.virtualRange)throw new Error('组件结构选项与静态声明不一致');
        const shadow=isVirtual?styleRoot:element.attachShadow({mode:'open'}),container=isVirtual?element:document.createElement('div');
        let css,externalStyle,sharedStyle;
        if(componentTools){const receives=(config.componentOptions?.[id]?.styleIsolation||'isolated')!=='isolated',usesPage=isVirtual&&componentTools.styleDomain(config,id)===componentTools.styleDomain(config,pageRoute)&&shadow===(document.head||document.body);if(receives&&!usesPage)sharedStyle=isVirtual?componentTools.sharedStyle(shadow,descriptor.id,config.componentOptions?.[id]?.scopeId || id):componentTools.style(shadow,'',descriptor.id);css=componentTools.style(shadow,componentStyleText(id,isVirtual),descriptor.id,isVirtual,config.componentOptions?.[id]?.scopeId || id);externalStyle=componentTools.style(shadow,'',descriptor.id,isVirtual);}
        else{css=document.createElement('style');externalStyle=document.createElement('style');css.nonce=document.querySelector?.('style[nonce]')?.nonce||document.querySelector?.('script[nonce]')?.nonce||'';externalStyle.nonce=css.nonce;css.textContent=config.componentStyles[id];shadow.append(css,externalStyle);}
        if(!isVirtual){container.className='weapp-component-root';shadow.append(container);}
        const parking=isVirtual?componentTools.range():element;if(isVirtual)parking.projection=true;
        record={id,instanceId:descriptor.id,identity:next.identity,externalClasses:descriptor.externalClasses,element,virtual:isVirtual,parking,styles:[sharedStyle,css,externalStyle].filter(Boolean),view:createView(descriptor.id,id,{mount:container,pageMount:placement?.pageMount||mount,generics:descriptor.generics,virtual:isVirtual,styleRoot:shadow,appTypesInShadow:isVirtual?appTypesInShadow:eventTools.styleDomain(config,id)==='@app',ancestorContext:eventTools.styleDomain(config,id)==='@app'?ancestorContext:undefined,externalStyle,sharedStyle,pageRoute,parking,eventParent:()=>elements.get(element),parentId:port.logic.id,visible:desiredVisibility,lazyState})};
        components.set(element,record);visual.changed(instanceId);
      } else {
        if(!environment.remote&&metrics?.localRenderExperiment===true){
          const attrsChanged=JSON.stringify(old?.attrs||{})!==JSON.stringify(next.attrs||{});
          const projection=!!(old?.children?.length||next.children.length),external=!!record.externalClasses.length,pending=!record.view.isIdle();
          metrics.localRenderCandidates=(metrics.localRenderCandidates||0)+1;
          if(attrsChanged)metrics.localRenderBlockedAttrs=(metrics.localRenderBlockedAttrs||0)+1;
          if(projection)metrics.localRenderBlockedProjection=(metrics.localRenderBlockedProjection||0)+1;
          if(external)metrics.localRenderBlockedExternal=(metrics.localRenderBlockedExternal||0)+1;
          if(pending)metrics.localRenderBlockedPending=(metrics.localRenderBlockedPending||0)+1;
          if(next.forced?.length)metrics.localRenderBlockedForced=(metrics.localRenderBlockedForced||0)+1;
          // Projected nodes need refreshed logical/event ownership; pending receipts must still be awaited.
          if(!attrsChanged&&!projection&&!external&&!next.forced?.length&&record.identity===next.identity&&!pending){
            metrics.localRenderSkips=(metrics.localRenderSkips||0)+1;return;
          }
        }
        yield request('component.properties',{id:record.instanceId,attrs:Object.fromEntries(Object.entries(next.attrs).filter(([,value])=>value!==undefined)),dataset:next.dataset,forced:next.forced,key:next.identity});
      }
      const classes = {};
      for (const name of record.externalClasses) {
        const raw = next.attrs[name] === undefined ? '' : next.attrs[name];
        if (typeof raw !== 'string' || raw.length > 512) throw new Error('外部样式类需要有效字符串');
        classes[name] = classNames(raw).split(/\s+/).filter(Boolean);
        if (classes[name].length > 16 || classes[name].some(token => !/^[A-Za-z_-][A-Za-z0-9_-]*$/.test(token))) throw new Error('外部样式类名无效');
      }
      const rules=eventTools.selectExternalRules(config.externalStyleRules[route]||[],inheritedRules,Object.values(classes).flat());
      record.view.setExternal(classes, rules);
      record.identity = next.identity;
      yield* patchChildren(record.parking,old?.children||[],next.children,next);record.view.project(next.children);
      // Projection and external styles can change the child tree independently of its data.
      const reuse = !old?.children?.length && !next.children.length && !record.externalClasses.length;
      const receipt=record.view.render(reuse);if(metrics)metrics.componentRenders=(metrics.componentRenders||0)+1;if(receipt&&!receipt.settled)childCommits.push(receipt.done);
      // A component may be created during its already-visible page's first
      // render, before the page-level visibility pass has seen it. Propagate
      // the current visibility after its initial render so controls guarded by
      // the view receiver (camera, picker, etc.) can become live immediately.
      if(desiredVisibility){
        const visibilityReceipt=record.view.visibility(true);
        const ready=visibilityReceipt?.done||receipt?.done;
        if(ready)childCommits.push(Promise.resolve(ready).then(()=>record.view.refreshCamera?.()));
        else record.view.refreshCamera?.();
      }
      return;
    }
    if(next.tag==='slot'){
      const {assigned,released}=projection.assign(next,projectedNodes,old?._assigned||[],node=>node.element);slotNodes.set(next.viewNodeId,{node:next,assigned});
      for(const node of released)releaseProjection(node,old);
      next._assigned=assigned;projection.link(next,assigned);for(const node of assigned)eventTools.markProjection(node,instanceId,true);
      if(virtual){
        if(assigned.length){for(const node of old?.children||[]){yield* drop(node);node.element.remove();}next.children=[];for(const node of assigned)componentTools.move(node.element,element,null);ancestorContext?.moved();return;}
      }
    }
    editorControls?.prepare(element);
    yield* patchChildren(keyboardAccessories?.children(element,next)||nativeControls?.children?.(element)||element, old?.children || [], next.children,next);
    if(next.virtualList)virtualLists.attach(next.virtualList,nativeControls?.children?.(element)||element,next.children.filter(child=>!child.virtualSpacer).map(child=>child.element));
    keyboardAccessories?.patch(element,next);editorControls?.patch(element,next);editorControls?.identify(element,next.viewNodeId);nativeControls?.patch(element,next,old);interactiveControls?.patch(element,next,old);layerControls?.patch(element,next,old);pickerControls?.patch(element,next);if(next.tag==='scroll-view'&&element.weappScrollContext){root.__nowScrollContexts??=new Map();root.__nowScrollContexts.set(next.viewNodeId,element.weappScrollContext);}
  }
  function* dropRenderTrees(remove) {
    const dropped=new Set();
    // A failed patch may already have created nodes absent from the last complete tree.
    for(const node of [...incompleteTree,...previous]){
      yield* drop(node,dropped);
      if(remove)node.element?.remove();
    }
    incompleteTree=[];
    previous=[];
  }
  function* drop(node,dropped) {
    if(dropped){
      if(!node.element)return;
      if(dropped.has(node.element)){
        for(const child of node.children||[])yield* drop(child,dropped);
        return;
      }
      dropped.add(node.element);
    }
    if(node.virtualList)virtualLists?.remove(node.virtualList);
    if(node.element){builtins.remove(node.element,node);environment.canvasTransfer?.remove(node.element.weappCanvas||node.element);forgetImage(node.element);}
    videoControls?.remove(node.element);mapControls?.remove(node.element);const webViewRemoval=webViewControls?.remove(node.element);if(webViewRemoval?.then)yield webViewRemoval;cameraControls?.remove(node.element);a11y?.remove(node.element);keyboardAccessories?.remove(node.element);editorControls?.remove(node.element);textInputs.remove(node.element);interactions.remove(node.element);pickerControls?.remove(node.element);nativeControls?.remove(node.element);interactiveControls?.remove(node.element);layerControls?.remove(node.element);root.__nowScrollContexts?.delete(node.viewNodeId);port.receiver.remove(node.viewNodeId);viewElements.delete(node.viewNodeId);
    const ownedComponent=components.get(node.element);if(ownedComponent){const receipt=ownedComponent.view.project([]);if(receipt?.done)yield receipt.done;}
    if(node.tag==='slot'){slotNodes.delete(node.viewNodeId);for(const projected of node._assigned||[])releaseProjection(projected,node);}
    for (const child of node.children || []) yield* drop(child,dropped);
    if (node.element?.style) visual.clearAnimation(instanceId,node.element);
    const record = components.get(node.element); if (record) { components.delete(node.element); yield request('component.destroy',{id:record.instanceId});for(const style of record.styles||[])style.remove();visual.changed(instanceId); }
  }
  function* notifyMoved(node){
    // Light children and shadow children precede their containing component.
    for(const child of node.children||[])yield* notifyMoved(child);
    const record=components.get(node.element);
    if(record){
      const receipt=record.view.moved();if(receipt?.done)yield receipt.done;else if(receipt?.then)yield receipt;
      yield request('component.move',{id:record.instanceId});
    }
  }
  function moved(){return drive((function*(){for(const node of previous)yield* notifyMoved(node);})());}
  function* patchChild(node, previous, logicalParent) {
    node.logicalParent = logicalParent;
    if (previous) {
      node.projectedParent = previous.projectedParent;
      node.element = previous.element;
      node.viewNodeId = previous.viewNodeId;
    } else {
      node.viewNodeId = node.tag === '#text' ? undefined : port.receiver.node();
      node.element = create(node);
    }
    if (node.viewNodeId) viewElements.set(node.viewNodeId, node.element);
    yield* patch(node.element, previous || null, node);
  }
  function inspectBranch(node, sources) {
    // These boundaries have host effects or special insertion/projection paths.
    switch (node.tag) {
      case 'web-view': case 'slot': case 'keyboard-accessory': case 'editor-portal': return false;
    }
    if (Object.hasOwn(usingMap, node.tag)) sources.add(usingMap[node.tag]);
    return (node.children || []).every(child => inspectBranch(child, sources));
  }
  function* patchChildren(parent, old, next,logicalParent=null) {
    const plan=reconciler.plan(old,next),removed=new Set(plan.removeFirst);
    const prepared = new Set();
    let swapped;
    if (environment.remote && plan.removeFirst.length && !parent.projection) {
      // Different tags at the same unkeyed template position are alternate
      // branches, not replacements of a keyed component instance. Keep the
      // old frame visible while preparing a disjoint alternate off-DOM.
      const sources = new Set();
      const alternatives = new Map();
      let stageable = true;
      for (const oldNode of plan.removeFirst) {
        const safe = inspectBranch(oldNode, sources);
        stageable = stageable && safe;
        if (safe && oldNode.key === undefined && oldNode.identity !== undefined) alternatives.set(oldNode.identity, oldNode);
      }
      const replacements = [];
      const firstCommit = childCommits.length;
      for (const {node, previous: candidate} of plan.entries) {
        if (candidate) continue;
        const incoming = new Set();
        if (!inspectBranch(node, incoming)) continue;
        const oldNode = node.key === undefined ? alternatives.get(node.identity) : undefined;
        // If either branch uses the same declared component source, or the
        // change is a keyed list update, finish old lifetimes before creation.
        if (incoming.size && (!stageable || (sources.size && (!oldNode || [...incoming].some(source => sources.has(source)))))) continue;
        yield* patchChild(node, null, logicalParent);
        prepared.add(node);
        if (oldNode) replacements.push([oldNode, node]);
      }
      if (childCommits.length > firstCommit) yield Promise.all(childCommits.slice(firstCommit));
      // Publish each ready alternate and remove its predecessor in one DOM
      // turn, before an asynchronous destroy can let an empty frame paint.
      for (const [oldNode, node] of replacements) {
        const anchor = componentTools ? componentTools.physical(oldNode.element)[0] : oldNode.element;
        if (!Array.prototype.includes.call(parent.childNodes, anchor)) continue;
        if (componentTools) componentTools.move(node.element, parent, anchor);
        else parent.insertBefore(node.element, anchor);
        oldNode.element.remove();
        (swapped ||= new Set()).add(oldNode);
      }
    }
    for(const node of plan.removeFirst){
      // Keyed list replacements still leave layout before asynchronous
      // cleanup; projected slots retain their separate ownership handoff.
      const detachFirst=environment.remote && !parent.projection;
      if(detachFirst && !swapped?.has(node)) node.element?.remove();
      yield* drop(node);
      if(!detachFirst) node.element?.remove();
    }
    let cursor=componentTools?parent.childNodes[0]||null:null;
    const projectedOrder=parent.projection?old.filter(node=>!removed.has(node)).map(node=>node.element):null;
    for (let index = 0; index < next.length; index++) {
      const {node,previous:candidate}=plan.entries[index],match=!!candidate;
      if (!prepared.has(node)) yield* patchChild(node, candidate, logicalParent);
      let moved=false;
      if(node.tag==='keyboard-accessory'){if(!match)parent.append(node.element);}
      else if(logicalParent?.tag==='editor'&&node.tag==='editor-portal'){if(!match)parent.append(node.element);}
      else if(componentTools&&parent.projection){
        // Physical projection is applied by the receiving slot; track declaration order here.
        if(projectedOrder[index]!==node.element){const previousIndex=projectedOrder.indexOf(node.element);if(previousIndex>=0)projectedOrder.splice(previousIndex,1);projectedOrder.splice(index,0,node.element);moved=!!match;}
        if(!match)componentTools.move(node.element,parent,null);
      }
      else if(componentTools){if(cursor!==componentTools.physical(node.element)[0]){componentTools.move(node.element,parent,cursor);moved=true;}cursor=componentTools.after(parent,node.element);}
      else{const reference=parent.childNodes[index]||null;if(reference!==node.element){parent.insertBefore(node.element,reference);moved=true;}}
      if(match&&moved){ancestorContext?.moved();if(node.viewNodeId)pendingRelationMoves.push(node.viewNodeId);yield* notifyMoved(node);}
    }
    for (const node of plan.removeLast) { yield* drop(node); node.element.remove(); }
  }
  function* renderDOM() {
    if (disposed) return;
    childCommits=[];
    // Reset this render’s WXS budget; evaluation is synchronous before any DOM yield.
    template.wxs?.reset();
    const evaluated=evaluator.evaluate(renderedData,renderRoots),next=config.componentPlaceholders?placeholderNodes(evaluated.nodes):evaluated.nodes,templateCalls=evaluated.templateCalls;if(metrics){metrics.viewRenders=(metrics.viewRenders||0)+1;metrics.viewNodes=(metrics.viewNodes||0)+next.length;metrics.templateCalls=(metrics.templateCalls||0)+templateCalls;}
    if(placement&&next.some(node=>['page-meta','navigation-bar'].includes(node.tag)))throw new ErrorType('页面配置节点只能用于页面根',{code:'INVALID_ARGUMENT'});
    pageMeta?.validate(next);
    incompleteTree=next;
    yield* patchChildren(mount,previous,next);
    if(ancestorContext&&mount.isConnected)ancestorContext.sync();
    previous=next;
    incompleteTree=[];
    const metaCommit=pageMeta?.update(next);if(metaCommit?.then)yield metaCommit;textInputs.flush(previous);keyboardAccessories?.flush();editorControls?.flush();nativeControls?.flush();interactiveControls?.flush();layerControls?.flush();refreshControls();a11y?.flush();cameraControls?.flush();
    yield* commitTree();
    for(const record of components.values()){
      const connected=record.element.isConnected;
      // Only a successful logical attach can establish the connected cache.
      // Unattached ancestors and disconnected DOM must still be retried.
      if(connected&&record.confirmedConnected===true)continue;
      const reply=yield request('component.attach',{id:record.instanceId,connected});
      record.confirmedConnected=connected&&reply?.attached===true;
    }
    forms.sync(previous);
    if(childCommits.length)return Promise.all(childCommits).then(()=>virtualLists?.flush());
    virtualLists?.flush();
  }
  function render(reuse = false){
    if(disposed)return;
    const data=request('data');
    const dataKey=environment.remote ? JSON.stringify(data) : undefined;
    if (reuse && dataKey !== undefined && dataKey === acknowledgedData && isIdle()) return;
    const forced=[...pendingRoots];pendingRoots.clear();dirty=false;
    const commit=()=>port.logic.isBroken()?port.logic.reset(data):port.logic.update(data,forced);
    let receipt=commit();
    if(receipt.error?.code==='VIEW_REVISION')receipt=commit();
    else if(!receipt.settled){
      // An earlier render can fail while this revision is waiting in the receiver queue.
      let attempt=receipt,settled=false,error;
      const done=attempt.done.catch(cause=>{
        if(disposed||cause.code!=='VIEW_REVISION')throw cause;
        attempt=commit();
        return attempt.done;
      }).then(value=>{settled=true;return value;},cause=>{settled=true;error=cause;throw cause;});
      done.catch(()=>{});
      receipt={get revision(){return attempt.revision;},get settled(){return settled;},get error(){return error;},done};
    }
    if (environment.remote) receipt.done.then(() => { acknowledgedData = dataKey; }, () => { acknowledgedData = undefined; });
    trackCommit?.(receipt.done);
    if(receipt.error)throw receipt.error;
    injectAfterCommit(receipt);
    return receipt;
  }
  function schedule(callback) {
    if(callback!==undefined&&(!Number.isSafeInteger(callback)||callback<1))throw new Error('视图回调令牌无效');
    if(callback)callbacks.push(callback);if(scheduled)return;scheduled=true;
    Promise.resolve().then(()=>{scheduled=false;if(disposed)return;const ready=callbacks;callbacks=[];let receipt;try{receipt=render();}catch(error){request('callback.cancel',{ids:ready});throw error;}const finish=()=>{if(!disposed)ready.forEach(callback=>request('callback',{id:callback}));};if(receipt&&!receipt.settled)receipt.done.then(finish,error=>{if(!disposed){request('callback.cancel',{ids:ready});throw error;}});else finish();});
  }
  function* commitTree(){
    const nodes=[];
    function walk(values,parentNodeId){for(const node of values){if(node.viewNodeId){const component=components.get(node.element);nodes.push({nodeId:node.viewNodeId,parentNodeId,tag:node.tag,elementId:string(node.attrs.id),classes:node.element.className.split(/\s+/).filter(Boolean),...(component?{componentId:component.instanceId}:{})});walk(node.children||[],node.viewNodeId);}else walk(node.children||[],parentNodeId);}}
    walk(previous,null);
    const snapshot=JSON.stringify(nodes),moved=pendingRelationMoves.filter(id=>nodes.some(node=>node.nodeId===id));pendingRelationMoves=[];
    // Reuse only an acknowledged topology. Movement still carries relation hooks,
    // even when the final logical node list is unchanged.
    if(snapshot===confirmedTree&&!moved.length)return;
    if(metrics){metrics.treeCommits=(metrics.treeCommits||0)+1;metrics.treeNodes=(metrics.treeNodes||0)+nodes.length;metrics.treeBytes=(metrics.treeBytes||0)+snapshot.length;}
    confirmedTree=null;
    const revision=++treeRevision,reply=yield request('tree.commit',{revision,nodes,moved});
    if(reply?.revision===revision)confirmedTree=snapshot;
  }
  function pageLifetime(name,value){if(environment.remote)return {};return request('lifecycle',{name,...(value===undefined?{}:{value})});}
  function markChanges(patch) { dirty=true;Object.keys(patch).forEach(path => pendingRoots.add(path.split(/[.\[]/)[0])); }
  function classNames(value) { return string(value).split(/\s+/).flatMap(name => Object.hasOwn(externalClasses, name) ? externalClasses[name] : [name]).filter(Boolean).join(' '); }
  function releaseProjection(node,slot){
    const current=projectedNodes.find(next=>next.element===node.element)||node;
    // A newer slot patch may already own this element; an old slot must not clear it.
    if(!projection.release(node,slot,current))return;
    eventTools.markProjection(current,instanceId,false);
    if(virtual){componentTools.move(current.element,placement.parking,null);ancestorContext?.moved();}
  }
  function project(nodes){const keep=new Set(nodes.map(node=>node.element));for(const record of slotNodes.values())for(const node of record.assigned)if(!keep.has(node.element))releaseProjection(node,record.node);projection.prepare(nodes);projectedNodes=nodes;slotNodes.clear();}
  function setExternal(classes, rules) { externalClasses = classes; inheritedRules = rules; const css = eventTools.uniqueRules(eventTools.ruleTexts(rules)).join('\n'),resolved=componentTools?componentTools.css(css,instanceId,virtual,scopeId):css; if (placement?.externalStyle && placement.externalStyle.textContent !== resolved) placement.externalStyle.textContent = resolved; }
  function refreshControls(){interactions.flush();pickerControls?.flush();for(const record of components.values())record.view.refreshControls();}
  function visibility(value){
    desiredVisibility=value;
    // Publish protocol visibility before flushing controls. In the Worker
    // backend the receiver lives in this same context, and controls such as
    // camera use receiver.isVisible() as their live guard. Flushing first
    // leaves a newly shown page idle until another lifecycle event happens.
    const receipt=port.logic.visibility(value);
    webViewControls?.visibility(value);videoControls?.visibility(value);cameraControls?.visibility(value);a11y?.visibility(value);if(!placement)backToTop?.visibility(value);environment.canvasTransfer?.visibility(instanceId,value);pageMeta?.visibility(value);keyboardAccessories?.visibility(value);editorControls?.visibility(value);textInputs.visibility(value);if(!value)interactions.cancelOwner(instanceId);pickerControls?.visibility(value);nativeControls?.visibility(value);interactiveControls?.visibility(value);layerControls?.visibility(value);
    keyboardAccessories?.flush();editorControls?.flush();if(value){nativeControls?.flush();interactiveControls?.flush();layerControls?.flush();}
    // The full render carries this intent even when a broken receiver rejects the visibility delta.
    if(receipt.error&&receipt.error.code!=='VIEW_REVISION')throw receipt.error;
    for(const record of components.values()){
      const childReceipt=record.view.visibility(value);
      if(value&&childReceipt?.done)Promise.resolve(childReceipt.done).then(()=>record.view.refreshCamera?.()).catch(()=>{});
    }
  }
  function refreshCamera(){cameraControls?.flush();for(const record of components.values())record.view.refreshCamera?.();}
  const interactive=()=>{if(!disposed){refreshCamera();pageMeta?.flush();textInputs.flush();keyboardAccessories?.flush();editorControls?.flush();nativeControls?.flush();interactiveControls?.flush();layerControls?.flush();for(const element of viewElements.values())if(element.weappDeferredLoad&&element.weappDeferredLoad===element.getAttribute?.('src')&&element.complete&&element.naturalWidth){element.weappDeferredLoad=null;emitNative(element,'load',{width:element.naturalWidth,height:element.naturalHeight});}}};const interactiveTarget=mount.virtualRange?placement?.parking||document:mount;interactiveTarget.addEventListener?.('now-page-interactive',interactive);
  const resized=()=>{if(!disposed){pageMeta?.resize();schedule();}};root.addEventListener?.('resize',resized);
  const releaseImages=root.__nowImageResources?.subscribe(()=>{if(!disposed)schedule();});
  function destroy(){if(disposed)return;lazyState.views.delete(schedule);pendingLazy.clear();if(!placement)lazyState.closed=true;webViewControls?.dispose();videoControls?.dispose();mapControls?.dispose();cameraControls?.dispose();a11y?.dispose();pageMeta?.dispose();virtualLists?.dispose();for(const entry of remoteImages.values())entry.task?.abort?.();remoteImages.clear();root.removeEventListener?.('resize',resized);interactiveTarget.removeEventListener?.('now-page-interactive',interactive);keyboardAccessories?.dispose();editorControls?.dispose();textInputs.dispose();interactions.disposeOwner(instanceId);project([]);pickerControls?.dispose();nativeControls?.dispose();interactiveControls?.dispose();layerControls?.dispose();disposed=true;releaseAncestorHost?.();releasePageStyle?.();sharedPageStyle?.remove();for(const style of ownedStyles)style.remove();releaseImages?.();callbacks=[];port.logic.destroy();return drive((function*(){yield* dropRenderTrees(false);components.clear();viewElements.clear();})());}
  async function query(operations){
    const receipt=render();if(receipt&&!receipt.settled)await receipt.done;if(disposed)throw new ErrorType('视图已销毁',{code:'PAGE_UNLOADED'});
    const tools=queryTools,selector=config.componentSelector(message=>new ErrorType(message,{code:'INVALID_ARGUMENT'}));
    const nodes=new Map();function walk(values,parent){for(const node of values){if(!node.element||node.tag==='#text')continue;nodes.set(node.viewNodeId,{nodeId:node.viewNodeId,parentNodeId:parent,tag:node.tag,elementId:String(node.attrs?.id||''),classes:(node.element.className||'').split(/\s+/).filter(Boolean),element:node.element});walk(node.children||[],node.viewNodeId);}}walk(previous,null);
    let viewport=mount;for(let parent=mount;parent;parent=parent.parentElement||parent.getRootNode?.().host||parent.host){if(parent.hasAttribute?.('is')){viewport=parent;break;}}
    return tools.measure(root,mount,operations,value=>{const parts=selector.parse(value);return [...nodes.values()].filter(node=>!node.element.virtualRange&&selector.matchesNode(node,parts,nodes)).map(node=>node.element);},element=>{const attrs=elements.get(element)?.attrs||{},dataset={};for(const[key,value]of Object.entries(attrs))if(key.startsWith('data-')&&value!==undefined)dataset[key.slice(5).replace(/-([a-z])/g,(_match,char)=>char.toUpperCase())]=JSON.stringify(value);return{dataset};},viewport,{imageSource:canvasImageSource,contextMarker:environment.remote,...(environment.remote?{editorMarker:element=>({__nowEditorContext:{ownerId:instanceId,nodeId:elements.get(element).viewNodeId}})}:{}),...(environment.remote?{nodeMarker:element=>({__nowCanvasNode:{ownerId:instanceId,nodeId:elements.get(element).viewNodeId,width:Number((element.weappCanvas||element).width)||300,height:Number((element.weappCanvas||element).height)||150}})}:{})});
  }
  refreshSharedStyles();
  function isIdle() {
    return !disposed && !dirty && !scheduled && !port.logic.isBroken() && !port.logic.inspect().pending &&
      [...components.values()].every(record => record.confirmedConnected === record.element.isConnected && record.view.isIdle());
  }
  const api={refreshSharedStyles,refreshCamera,camera:(method,value)=>cameraControls.execute(method,value),video:(method,value)=>video(method,value),map:(method,value)=>map(method,value),isIdle,editor:(nodeId,method,value)=>editorControls.execute(nodeId,method,value),canvasNode:nodeId=>{const found=viewElements.get(nodeId),element=found?.weappCanvas||found;if(disposed||!element||String(element.tagName).toUpperCase()!=='CANVAS')throw new ErrorType('画布节点已销毁',{code:'PAGE_UNLOADED'});return element;},back:()=>layerControls?.back()||false,project,query,render,schedule,pageLifetime,markChanges,setExternal,visibility,refreshControls,moved,
    show(reuse){mount.hidden=false;visibility(true);const receipt=render(reuse);pageLifetime('show');if(root.scrollTo)root.scrollTo(scroll[0],scroll[1]);return receipt;},
    hide(){visibility(false);pageLifetime('hide');scroll=[root.scrollX||0,root.scrollY||0];},
    destroy
  };
  lazyState.views.add(schedule);
  return environment.wrap ? environment.wrap(instanceId,api) : api;
  }
  return createView;
}

module.exports=createDomBackend;
