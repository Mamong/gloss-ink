"use strict";
function createBrowserAttributes(options){
 const {root,Error:ErrorType=Error,textInputs={value:()=>false},string=value=>value==null?'':String(value),style=value=>string(value),classNames=value=>string(value),asset=()=>{throw new ErrorType('缺少资源解析接口',{code:'INVALID_ARGUMENT'});},remoteImages=new Map(),deferImage=()=>false,schedule=()=>{},live=()=>true,registry,canvasTransfer,accessibility,owner}=options;
 const ownerClass=token=>{token=String(token);return 'data-v-'+(/^p[a-f0-9]{12}$/.test(token)?token.slice(1):token);};
 const ownerClasses=value=>String(value??'').trim().split(/\s+/).filter(Boolean).map(ownerClass);
 const builtinClasses=Object.freeze({input:'weapp-input',textarea:'weapp-textarea',checkbox:'weapp-checkbox-input',radio:'weapp-radio-input',switch:'weapp-switch-input',image:'weapp-image',label:'weapp-label',form:'weapp-form','page-container':'weapp-page-container'});
 const classesFor=(tag,attrs)=>[builtinClasses[tag],'weapp-'+tag,tag==='switch'&&attrs?.type==='checkbox'?'weapp-checkbox-input':null].filter(Boolean);
 const environment={canvasTransfer};
  // CSS backgrounds cannot opt into CORS. Keep the normal background path for
  // CORP-only sources, but display the decoded anonymous Image on a successful
  // retry instead of issuing a second no-cors background request for that URL.
  function fitCorsImage(image,mode='scaleToFill') {
    image.style.objectFit = {scaleToFill:'fill',aspectFit:'contain',aspectFill:'cover',widthFix:'contain',heightFix:'contain'}[mode] || 'none';
    image.style.objectPosition = ['scaleToFill','widthFix','heightFix'].includes(mode) ? '0% 0%' : ['aspectFit','aspectFill'].includes(mode) ? '50% 50%' : mode;
  }
  function loadImage(element,content,url,attrs) {
    const generation=element.weappImageGeneration;
    function finish(image) {
      if(!live()||element.weappImageGeneration!==generation||element.weappImagePreload!==image)return false;
      image.onload=image.onerror=null;
      element.weappImagePreload=null;
      // A parked view can render the same source again after reattachment.
      if(!element.isConnected){element.weappImageUrl=null;return false;}
      return true;
    }
    const reveal=()=>{
      element.removeEventListener('load',reveal);
      if(element.weappImageReveal===reveal)element.weappImageReveal=null;
      if(element.weappImageGeneration!==generation)return;
      element.weappImageLoaded=true;content.style.opacity='1';element.style.opacity='1';
    };
    if(attrs['fade-in']!==false){element.weappImageReveal=reveal;element.addEventListener('load',reveal);}
    if(typeof root.Image!=='function')return;
    function attempt(anonymous) {
      const image=new root.Image();
      element.weappImagePreload=image;
      if(anonymous)image.crossOrigin='anonymous';
      image.onload=()=>{
        if(!finish(image))return;
        if(anonymous){
          image.alt='';image.setAttribute('aria-hidden','true');
          Object.assign(image.style,{display:'block',width:'100%',height:'100%',pointerEvents:'none'});
          fitCorsImage(image,element.weappImageMode);
          content.style.backgroundImage='';content.append(image);element.weappImageCors=image;
        }
        // The host is a custom element, not an HTMLImageElement. The event
        // bridge also reads these dimensions when replaying a hidden-page load.
        element.complete=true;
        element.naturalWidth=Number(image.naturalWidth)||0;
        element.naturalHeight=Number(image.naturalHeight)||0;
        reveal();
        element.dispatchEvent(new root.CustomEvent('load',{detail:{width:element.naturalWidth,height:element.naturalHeight}}));
      };
      image.onerror=()=>{
        if(!finish(image))return;
        if(!anonymous&&/^https:\/\//i.test(url)){attempt(true);return;}
        element.weappImageErrorGeneration=generation;
        element.dispatchEvent(new root.CustomEvent('error',{detail:{errMsg:'image:fail load failed'}}));
      };
      image.src=url;
    }
    attempt(false);
  }
  function attributes(element, old, node) {
    const next = node.attrs;accessibility?.validate(next);const imageElement=element.weappImageContent||element;
    if(element.virtualRange){element.attrs=next;element.dataset=node.dataset;element.setAttribute?.('data-now-component',node.tag);element.className=[next.class&&classNames(next.class),...classesFor(node.tag,next),...ownerClasses(owner)].filter(Boolean).join(' ');return;}
    element.setAttribute('data-now-component',node.tag);element.className = [next.class&&classNames(next.class),...classesFor(node.tag,next),...ownerClasses(owner)].filter(Boolean).join(' ');
    for (let name of new Set([...Object.keys(old || {}), ...Object.keys(next)])) {
      if(node.tag==='web-view'&&name==='src')continue;
      const value = next[name];if(accessibility&&(name.startsWith('aria-')||name==='tabindex'))continue;if(node.tag==='picker'&&['mode','range','range-key','value','start','end','fields','disabled'].includes(name))continue; if (name === 'animation') continue; if (name === 'class' || Object.is(old?.[name], value) && !(name==='src'&&/^(?:(?:nowfile|nowsaved):|https:)\/\//.test(String(value))) && !node.forced?.includes(name)) continue;
      if(node.tag==='switch'&&name==='type'){if(value==null){element.removeAttribute('switch-type');continue;}if(!['switch','checkbox'].includes(value))throw new ErrorType('switch.type只支持switch/checkbox',{code:'INVALID_ARGUMENT'});element.setAttribute('switch-type',String(value));continue;}
      if(node.tag==='swiper-item'&&name==='skip-hidden-item-layout'){if(typeof value!=='boolean')throw new ErrorType('swiper-item.skip-hidden-item-layout需要boolean',{code:'INVALID_ARGUMENT'});element.setAttribute('data-now-skip-hidden',String(value));continue;}
      if(node.tag==='form'&&name==='report-submit-timeout'){const timeout=Number(value);if(!Number.isFinite(timeout)||timeout<0||timeout>60000)throw new ErrorType('form.report-submit-timeout需要0–60000数值',{code:'INVALID_ARGUMENT'});element.setAttribute('data-now-report-submit-timeout',String(timeout));continue;}
      if (name === 'style') { element.style.cssText=style(value,node.origin); continue; }
      if (node.tag === 'canvas') {
        if (name === 'disable-scroll') { if (typeof value !== 'boolean') throw new ErrorType('canvas.disable-scroll需要boolean', {code:'INVALID_ARGUMENT'}); element.style.touchAction = value === false ? 'auto' : 'none'; continue; }
        if (name === 'width' || name === 'height') { const size = Number(value); if (!Number.isInteger(size) || size < 1 || size > 4096) throw new ErrorType('canvas.' + name + '需要1–4096的整数', {code:'INVALID_ARGUMENT'}); if(!environment.canvasTransfer?.resize(element,name,size)){element.setAttribute(name, String(size));element[name]=size;} continue; }
        if (name === 'canvas-id') { if (value === undefined) element.removeAttribute('canvas-id'); else element.setAttribute('canvas-id', string(value)); continue; }
      }
      if(name==='lang'&&['button','input','textarea'].includes(node.tag)){if(typeof value!=='string'||value.length>35||/[\x00-\x1f\x7f]/.test(value))throw new ErrorType('lang需要最多35字符的字符串',{code:'INVALID_ARGUMENT'});element.lang=value;element.setAttribute('lang',value);continue;}
      if (name === 'value') { const desired = string(value); if(!textInputs.value(element,desired)&&element.value!==desired)element.value=desired; continue; }
      if (['hidden', 'disabled', 'checked'].includes(name)) { element[name] = !!value; continue; }
      if(['focus','auto-focus','cursor','selection-start','selection-end','cursor-color','placeholder-class','placeholder-style'].includes(name))continue;
      if(node.tag==='text'&&['selectable','user-select','space','decode','overflow','max-lines','select-on-gesture'].includes(name))continue;
      if (name === 'background-size'&&node.tag==='image'){(element.weappImageWrapper||imageElement).style.backgroundSize=string(value);continue;}
      if (name === 'fade-in' && node.tag==='image') { if(typeof value!=='boolean') throw new ErrorType('image.fade-in需要boolean',{code:'INVALID_ARGUMENT'}); element.dataset.nowFadeIn=String(value); continue; }
      if (name === 'preload' && node.tag==='image') { if(typeof value!=='boolean') throw new ErrorType('image.preload需要boolean',{code:'INVALID_ARGUMENT'}); imageElement.loading=value?'eager':'lazy'; element.loading=imageElement.loading; continue; }
      if (name === 'forceHttps' && node.tag==='image') { if(typeof value!=='boolean') throw new ErrorType('image.forceHttps需要boolean',{code:'INVALID_ARGUMENT'}); continue; }
      if (name === 'webp' && node.tag==='image') { if(typeof value!=='boolean') throw new ErrorType('image.webp需要boolean',{code:'INVALID_ARGUMENT'}); continue; }
      if (name === 'show-menu-by-longpress' && node.tag==='image') { if(typeof value!=='boolean') throw new ErrorType('image.show-menu-by-longpress需要boolean'); element.dataset.nowImageMenu=String(value); continue; }
    if (node.tag === 'video') {
      if(name==='src'){
        const source=string(value);const url=asset(source,node.origin)||root.__nowImageResources?.get(source)||source;
        if(url&&element.getAttribute('src')!==url)element.setAttribute('src',url);if(!url&&element.getAttribute('src'))element.removeAttribute('src');continue;
      }
      if(['controls','autoplay','loop','muted','show-center-play-btn','show-fullscreen-btn','show-play-btn','show-progress','enable-progress-gesture'].includes(name)){element[name==='show-progress'?'controls':name]=!!value;continue;}
      if(name==='poster'){const url=asset(value,node.origin)||root.__nowImageResources?.get(String(value))||String(value||'');if(url)element.poster=url;continue;}
      if(name==='object-fit'){element.style.objectFit=String(value||'contain');continue;}
      if(name==='initial-time'){const time=Number(value);if(Number.isFinite(time)&&time>=0&&!Number.isNaN(element.duration))try{element.currentTime=time;}catch(_){}continue;}
    }
      if (name === 'src') {
        const source=String(value??'');element.decoding='async';
        const deferred=next['lazy-load']&&/^(?:https:|nowfile:|nowsaved:)/.test(source)&&!remoteImages.get(source)?.data&&deferImage(element,source,()=>{if(live())schedule();});
        if(deferred&&element.weappImageRequest===source)continue;
        if(next.forceHttps&&/^http:\/\//i.test(source))throw new ErrorType('image.forceHttps拒绝http图片',{code:'INVALID_ARGUMENT'});
        const url=deferred?null:asset(value,node.origin);
        // CSSOM normalizes quotes and escapes. Track the resolved URL itself,
        // including transitions from a pending local resource to a blob URL.
        if(element.weappImageRequest===source&&element.weappImageUrl===url){
          if(element.weappImageLoaded){imageElement.style.opacity='1';element.style.opacity='1';}
          continue;
        }
        element.weappImageRequest=source;element.weappImageUrl=url;
        element.weappImageGeneration=(element.weappImageGeneration||0)+1;
        element.weappImageErrorGeneration=null;element.weappImageLoaded=false;
        if(element.weappImageReveal){element.removeEventListener('load',element.weappImageReveal);element.weappImageReveal=null;}
        if(element.weappImageCors){element.weappImageCors.remove();element.weappImageCors=null;}
        element.weappImagePreload=null;element.weappDeferredLoad=null;
        element.complete=false;element.naturalWidth=element.naturalHeight=0;
        imageElement.style.opacity=next['fade-in']===false?'1':'0';element.style.opacity=imageElement.style.opacity;
        const generation=element.weappImageGeneration;
        if(url){
          imageElement.style.backgroundImage='url('+JSON.stringify(String(url))+')';element.setAttribute('src',url);
          loadImage(element,imageElement,url,next);
        }else{
          imageElement.style.backgroundImage='';element.removeAttribute('src');
          if(deferred)continue;
          const failure=remoteImages.get(source)?.error?{message:remoteImages.get(source).error}:root.__nowImageResources?.error(source);
          if(failure&&element.weappImageErrorGeneration!==generation){
            element.weappImageErrorGeneration=generation;
            Promise.resolve().then(()=>{if(live()&&element.isConnected&&element.weappImageGeneration===generation)element.dispatchEvent(new root.CustomEvent('error',{detail:{errMsg:'image:fail '+failure.message}}));});
          }
        }
        continue;
      }
      if (node.tag === 'button' && name === 'size') {
        if (value == null) element.removeAttribute('size');
        else element.setAttribute('size', string(value));
        continue;
      }
      if (name === 'type' && node.tag === 'button') {
        if (value == null || value === false) element.removeAttribute('type');
        else element.setAttribute('type', string(value));
        continue;
      }
      if (['plain', 'loading'].includes(name) && node.tag === 'button') {
        if (value == null || value === false) element.removeAttribute(name);
        else element.setAttribute(name, value === true ? '' : string(value));
        continue;
      }
      if (name === 'type' && node.tag === 'input') { element.type = ['digit', 'idcard'].includes(value) ? 'text' : value || 'text'; if (value === 'digit') element.setAttribute('inputmode', 'decimal'); continue; }
      if (name === 'password') { if (value) element.type = 'password'; else if (old?.password) element.type = string(next.type || 'text'); continue; }
      if (name === 'maxlength' && Number(value) < 0) { element.removeAttribute('maxlength'); continue; }
      if (name === 'confirm-type') { element.setAttribute('enterkeyhint', string(value)); continue; }
      if (name === 'hover-class' || name === 'mode' || name === 'auto-height' || name === 'color') continue;
      if (name === 'scroll-x' || name === 'scroll-y') { element.style[name === 'scroll-x' ? 'overflowX' : 'overflowY'] = value ? 'auto' : 'hidden'; continue; }
      if (name === 'scroll-top' || name === 'scroll-left') continue;
      if (name === 'lazy-load') { element.setAttribute('loading', value ? 'lazy' : 'eager'); continue; }
      if (value === undefined || value === null || value === false) element.removeAttribute(name);
      else element.setAttribute(name, typeof value === 'object' ? JSON.stringify(value) : string(value));
    }
    if(node.tag==='image'){
      element.weappImageMode=next.mode;
      if(element.weappImageCors)fitCorsImage(element.weappImageCors,next.mode);
    }
    registry.patchAttributes(element,node,old);

  }
 return attributes;
}
module.exports=createBrowserAttributes;
