'use strict';
function createBuiltinCatalog(){
 const nodeNames=Object.freeze({
  // Virtual built-ins use a stable host element so compiled WXSS can target the
  // actual output element directly. Native-capability controls keep their
  // semantic element because input, form, media and canvas behavior depends on it.
  'functional-page-navigator':'now-weapp-functional-page-navigator',
  'match-media':'now-weapp-match-media',
  'web-view':'now-weapp-web-view',
  camera:'now-weapp-camera',
  'keyboard-accessory':'now-weapp-keyboard-accessory',
  editor:'now-weapp-editor',
  'editor-portal':'now-weapp-editor-portal',
  'page-meta':'now-weapp-page-meta',
  'navigation-bar':'now-weapp-navigation-bar',
  'root-portal':'now-weapp-root-portal',
  'page-container':'dialog',
  'picker-view':'now-weapp-picker-view',
  'picker-view-column':'now-weapp-picker-view-column',
  'movable-area':'now-weapp-movable-area',
  'movable-view':'now-weapp-movable-view',
  selection:'now-weapp-selection',
  progress:'now-weapp-progress',
  icon:'now-weapp-icon',
  slot:'slot',
  view:'now-weapp-view',
  text:'now-weapp-text',
  button:'now-weapp-button',
  input:'input',
  textarea:'textarea',
  image:'now-weapp-image',
  'scroll-view':'now-weapp-scroll-view',
  label:'label',
  navigator:'now-weapp-navigator',
  form:'form',
  'radio-group':'now-weapp-radio-group',
  'checkbox-group':'now-weapp-checkbox-group',
  slider:'now-weapp-slider',
  picker:'now-weapp-picker',
  swiper:'now-weapp-swiper',
  'swiper-item':'now-weapp-swiper-item',
  'rich-text':'now-weapp-rich-text',
  canvas:'div',
  video:'div',
  map:'now-weapp-map',
  radio:'input',
  switch:'input',
  checkbox:'input'
 });
 const icons=Object.freeze({circle:'○',success_circle:'✓',success:'✓',success_no_circle:'✓',info:'ⓘ',info_circle:'ⓘ',warn:'!',waiting:'◷',waiting_circle:'◷',cancel:'×',clear:'×',download:'↓',search:'⌕'});
const events = Object.freeze(['success','fail','cancel','play','pause','ended','timeupdate','loadedmetadata','waiting','progress','seeking','seeked','durationchange','fullscreenchange','markertap','callouttap','controltap','regionchange','poitap','labeltap','anchorpointtap','updated','stop','initdone','scancode','ready','statuschange','keyboardheightchange','pickstart','pickend','activeend','linktap','scrollstart','scrollend','selectionchange','keyboardcompositionstart','keyboardcompositionupdate','keyboardcompositionend','linechange','longpress','longtap','touchforcechange','tap', 'input', 'change', 'focus', 'blur', 'confirm', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'submit','reset','changing','scroll','scrolltoupper','scrolltolower','transition','animationfinish','refresherpulling','refresherrefresh','refresherrestore','refresherabort','refresherstatuschange','refresherwillrefresh','dragstart','dragging','dragend','scale','beforeenter','enter','afterenter','beforeleave','leave','afterleave','clickoverlay']);
const common = Object.freeze(['id', 'class', 'style', 'hidden', 'hover-class','hover-stop-propagation','hover-start-time','hover-stay-time', 'animation', 'slot', 'tabindex']);
const properties = {
  'functional-page-navigator':['name','args','version'],
  'web-view':['src'],
  camera:['mode','resolution','device-position','flash','frame-size'],
  'keyboard-accessory':[],
  editor:['read-only','placeholder','show-img-size','show-img-toolbar','show-img-resize','enable-formats','enterkeyhint','confirm-hold'], 'editor-portal':['key'],
  'page-meta':['background-text-style','background-color','background-color-top','background-color-bottom','root-background-color','page-style','page-font-size','root-font-size','page-orientation','scroll-top','scroll-duration'],
  'navigation-bar':['title','loading','front-color','background-color','color-animation-duration','color-animation-timing-func'],
  'root-portal':['enable'], 'page-container':['show','duration','position','round','overlay','close-on-slide-down','custom-style','overlay-style'],
  'canvas':['type','canvas-id','disable-scroll','width','height'],
  'picker-view':['value','indicator-style','indicator-class','mask-style','mask-class','immediate-change'], 'picker-view-column':[],
  'movable-area':['scale-area'], 'movable-view':['x','y','direction','disabled','out-of-bounds','inertia','damping','friction','scale','scale-min','scale-max','scale-value','animation'],
  selection:['disable-context-menu'],
  text:['selectable','user-select','space','decode','overflow','max-lines','select-on-gesture'],
  'match-media':['width','height','min-width','max-width','min-height','max-height','orientation'],
  progress:['percent','show-info','stroke-width','color','activeColor','backgroundColor','active','active-mode','duration','font-size'],
  icon:['type','size','color'],slot:['name'],form: ['report-submit','report-submit-timeout'], 'radio-group':['name'], 'checkbox-group':['name'], radio:['value','checked','disabled','color'], slider:['value','name','min','max','step','disabled','show-value','color','selected-color','activeColor','backgroundColor','block-size','block-color'],
  picker:['mode','range','range-key','value','disabled','start','end','fields','name','level','custom-item','header-text'],
  navigator: ['url', 'open-type', 'delta', 'target'],
  button: ['disabled', 'type', 'size', 'plain', 'loading', 'open-type', 'form-type', 'formType', 'lang'], input: ['name', 'value', 'type', 'placeholder', 'disabled', 'maxlength', 'focus', 'auto-focus', 'password', 'confirm-type','placeholder-class','placeholder-style','cursor','cursor-color','selection-start','selection-end','cursor-spacing','always-embed','confirm-hold','adjust-position','hold-keyboard'],
  textarea: ['name', 'value', 'placeholder', 'disabled', 'maxlength', 'focus', 'auto-focus', 'auto-height','placeholder-class','placeholder-style','cursor','selection-start','selection-end','confirm-type','cursor-spacing','confirm-hold','adjust-position','hold-keyboard','adjust-keyboard-to','fixed','show-confirm-bar','disable-default-padding'], map:['longitude','latitude','scale','markers','polyline','circles','controls','include-points','enable-3D','show-compass','show-scale','enable-overlooking','enable-zoom','enable-scroll','enable-rotate','show-location','polygons','setting','subkey','layer-style','rotate','skew','enable-poi'], video:['src','controls','autoplay','loop','muted','poster','initial-time','object-fit','show-center-play-btn','show-fullscreen-btn','show-play-btn','show-progress','enable-progress-gesture'], image: ['src','mode','lazy-load','alt','background-size','fade-in','preload','webp','forceHttps','show-menu-by-longpress'],
  swiper:['current','current-item-id','previous-margin','next-margin','easing-function','autoplay','interval','duration','circular','vertical','indicator-dots','indicator-color','indicator-active-color','indicator-margin','indicator-spacing','indicator-radius','indicator-width','indicator-height','indicator-alignment','indicator-offset','indicator-type','disable-touch','display-multiple-items','clip','snap-to-edge','scroll-with-animation'],'swiper-item':['item-id','skip-hidden-item-layout'], 'rich-text':['nodes','selectable','user-select','space'],
  'scroll-view': ['scroll-x','scroll-y','scroll-top','scroll-left','upper-threshold','lower-threshold','scroll-into-view','scroll-into-view-offset','scroll-into-view-alignment','scroll-with-animation','enable-flex','show-scrollbar','scroll-anchoring','refresher-enabled','refresher-triggered','refresher-threshold','refresher-default-style','refresher-background','refresher-two-level-enabled','refresher-two-level-triggered','refresher-two-level-threshold','refresher-two-level-close-threshold','refresher-two-level-scroll-enabled','refresher-ballistic-refresh-enabled','refresher-two-level-pinned','enable-back-to-top','enable-passive','bounces','fast-deceleration','reverse','clip','scroll-into-view-within-extent','enhanced','paging-enabled','using-sticky','type','associative-container','cache-extent','min-drag-distance','padding'], label: ['for'], switch: ['name','checked', 'disabled', 'color','type'], checkbox: ['checked', 'disabled', 'value', 'color']
};
 for(const values of Object.values(properties))Object.freeze(values);Object.freeze(properties);
 return Object.freeze({nodeNames,icons,events,common,properties,tags:Object.freeze(['functional-page-navigator','web-view','camera','keyboard-accessory','editor', 'editor-portal', 'page-meta', 'navigation-bar', 'view', 'text', 'button', 'input', 'textarea', 'image', 'scroll-view', 'label', 'switch', 'checkbox', 'navigator', 'form', 'radio', 'radio-group', 'checkbox-group', 'slider','picker','swiper','swiper-item','rich-text','icon','progress','match-media','picker-view','picker-view-column','movable-area','movable-view','selection','page-container','root-portal','canvas','video','map','block'])});
}
module.exports=createBuiltinCatalog;
