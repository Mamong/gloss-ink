'use strict';
const path = require('node:path').posix;
const {createHash} = require('node:crypto');
const postcss = require('postcss');
const selectors = require('postcss-selector-parser');
const values = require('postcss-value-parser');
const rpxUnits = require('./rpx')();
const ownerSelector = token => {
  token = String(token);
  return '.data-v-' + (/^p[a-f0-9]{12}$/.test(token) ? token.slice(1) : token);
};
function createStylesheetCompiler({tags:tagNames=[],hostTags:configuredHostTags={},cacheEntries=[]}={}){
const tags = new Set(tagNames);
const cachedEntries = new Set(cacheEntries), parsedSources = new Map();
const placeholderProperties=new Set(['color','font-size','font-weight','line-height']);
function placeholderClone(rule,name){
 const declaration=rule.nodes.filter(node=>node.type==='decl'&&placeholderProperties.has(node.prop.toLowerCase()));if(!declaration.length)return null;
 const attr=selectors.attribute({attribute:'data-now-placeholder',operator:'~=',value:name,quoteMark:'"'});attr.setValue(name,{quoteMark:'"'});
 return rule.clone({selector:attr.toString()+'::placeholder',nodes:declaration.map(node=>node.clone())});
}
function compileParts(entries, read, asset, diagnostic, scope, customTags = [], settings = {}) {
  const origins = new WeakMap(), tagSelectors = new Map();
  const pageHost = settings.pageOwner || scope ? '[is]' : 'body';
  const hostTags = Object.freeze({button:'now-weapp-button', page: pageHost, ...configuredHostTags});
  // WeChat WebView also applies chains such as `view button` and
  // `view > button` inside isolated components. Only admit bare built-in
  // ancestors here: page scope, ancestor modifiers and sibling relationships
  // need separate handling, especially across a real Shadow DOM boundary.
  function isGlobalType(selector) {
    const isBuiltin = node => node?.type === 'tag' && node.value !== 'page' && tags.has(node.value);
    let start = 0;
    for (const [index,node] of selector.nodes.entries()) {
      if (node.type !== 'combinator') continue;
      if (!['','>'].includes(node.value.trim()) || index !== start + 1 || !isBuiltin(selector.nodes[start])) return false;
      start = index + 1;
    }
    if (!isBuiltin(selector.nodes[start])) return false;
    let global = true;
    selector.walk(node => {
      if (['class', 'id'].includes(node.type) || (node.type === 'combinator' && node.parent !== selector)) global = false;
    });
    return global;
  }
  function scopeGlobalTypeAncestor(selector, {appAncestorOwner, shadowAncestorId}) {
    // Only admit `.class builtin[...]`. The verified page ancestor replaces
    // the original class with equal specificity in either DOM rendering path.
    if (!appAncestorOwner && !shadowAncestorId) return false;
    const [ancestor, relation, ...subject] = selector.nodes;
    if (ancestor?.type !== 'class' || /\s/.test(ancestor.value) || relation?.type !== 'combinator' || relation.value.trim() ||
        subject.some(node => node.type === 'combinator')) return false;
    const target = selectors.selector({nodes:subject.map(node => node.clone())});
    if (!isGlobalType(target)) return false;
    if (appAncestorOwner) {
      const marker = selectors().astSync(':where(' + ownerSelector(appAncestorOwner) + ')').first.first;
      selector.insertAfter(ancestor,marker);
    } else {
      const id=shadowAncestorId(ancestor.value);
      const marker=selectors().astSync(`:host(:where([data-now-wxss-ancestors~="${id}"]))`).first.first;
      marker.spaces.before=ancestor.spaces.before;
      marker.spaces.after=ancestor.spaces.after;
      ancestor.replaceWith(marker);
    }
    return true;
  }
  function load(file, ancestors = [], cache = false) {
    if (ancestors.includes(file)) { diagnostic('error', 'WXSS_IMPORT_CYCLE', file, 0, '样式循环引用：' + [...ancestors, file].join(' → ')); return postcss.root(); }
    // Keep reads and import callbacks per compilation (e.g. for source audit
    // and package boundaries). Only parsing is shared; transforms mutate ASTs.
    const source = read(file, true);
    if (source === null) { parsedSources.delete(file); return postcss.root(); }
    const cached = parsedSources.get(file);
    let parsed = cached;
    if (!parsed || parsed.source !== source) {
      try { parsed = {source, root:postcss.parse(source, {from: file})}; }
      catch (error) { parsed = {source, error:error.reason || error.message}; }
      if (cache || cached) parsedSources.set(file, parsed);
    }
    if (!parsed.root) { diagnostic('error', 'WXSS_SYNTAX', file, 0, parsed.error); return postcss.root(); }
    const root = cache || cached ? parsed.root.clone() : parsed.root;
    origins.set(root.source.input, file);
    root.walkAtRules('import', rule => {
      const nodes = values(rule.params).nodes.filter(node => node.type !== 'space' && node.type !== 'comment');
      const first = nodes[0];
      const request = first?.type === 'string' ? first.value : first?.type === 'function' && first.value === 'url' ? values.stringify(first.nodes).replace(/^['"]|['"]$/g, '') : null;
      if (!request || nodes.length !== 1 || /^(?:[a-z]+:|\/\/)/i.test(request)) { diagnostic('error', 'WXSS_IMPORT', file, rule.source.start.offset, '仅支持静态本地 @import，不支持媒体后缀或远程样式'); rule.remove(); return; }
      const target = request.startsWith('/') ? request.slice(1) : path.join(path.dirname(file), request);
      settings.onImport?.(file,target,rule.source.start.offset);
      rule.replaceWith(load(target, [...ancestors, file], cache).nodes);
    });
    return root;
  }
  // Collect definitions across the entire stylesheet list before rewriting
  // declarations: page.wxss can use a keyframe defined by app.wxss and vice
  // versa. Imports have already been expanded at their original positions.
  const roots = entries.map(file => [file, load(file, [], cachedEntries.has(file))]);
  const animations = new Map();
  const animationScope=scope||settings.keyframeScope;
  const localPrefix=settings.keyframePrefix||(animationScope&&'weapp_'+createHash('sha256').update(animationScope).digest('hex').slice(0,12)+'_');
  if (localPrefix) {
    const shared=settings.sharedKeyframes, localNames=new Set(), definitions=[];
    for (const [file,root] of roots) root.walkAtRules(rule => {
      if (!/keyframes$/i.test(rule.name)) return;
      const parsed = values(rule.params), name = parsed.nodes.find(node => ['word', 'string'].includes(node.type));
      if (!name) return;
      definitions.push({rule,parsed,name});
      if (shared && file!==shared.entry) localNames.add(name.value);
    });
    for (const {rule,parsed,name} of definitions) {
      // A local definition owns the whole name, even if conditional. Keep
      // both sets of definitions under that name, in original cascade order.
      const original=name.value, prefix=shared&&!localNames.has(original)?shared.prefix:localPrefix;
      const renamed=prefix+original;
      animations.set(original,renamed); name.value=renamed; rule.params=parsed.toString();
    }
  }
  function transform(file,root) {
    root.walkAtRules(rule => {
      if (rule.name.toLowerCase() === 'charset') { rule.remove(); return; }
      if (/rpx\b/i.test(rule.params)) diagnostic('error', 'WXSS_AT_RULE_RPX', file, rule.source.start.offset, '媒体查询等规则中的 rpx 暂不支持，请改用 px');
    });
    const placeholders=[];root.walkRules(rule=>{if(rule.parent.type==='atrule'&&/keyframes$/i.test(rule.parent.name))return;selectors(tree=>tree.each(selector=>{if(selector.nodes.length!==1||selector.nodes[0].type!=='class')return;const clone=placeholderClone(rule,selector.nodes[0].value);if(clone)placeholders.push([rule,clone]);})).processSync(rule.selector);});for(const[rule,clone]of placeholders)rule.after(clone);
    root.walkRules(rule => {
      if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
      if(settings.virtualHost&&/:host(?:-context)?\b/.test(rule.selector))diagnostic('error','VIRTUAL_HOST_STYLE',file,rule.source.start.offset,'virtualHost没有可供:host选择的元素；请使用模板内的class');
      if(settings.sharing){let complex=false;selectors(tree=>tree.each(selector=>{const nodes=selector.nodes;if(nodes[0]?.type!=='class'||nodes.slice(1).some(node=>node.type!=='pseudo'||node.nodes?.length))complex=true;})).processSync(rule.selector);if(complex)diagnostic('warning','SHARED_STYLE_SELECTOR',file,rule.source.start.offset,'共享样式只导出简单类及无参数伪类；此复杂规则仍只作用于本模板');}
      try {
        if (scope) rule.selector = selectors(tree => tree.each(selector => {
          const page = selector.nodes.find(node => node.type === 'tag' && node.value === 'page');
          // The route boundary must not make authored selectors more specific.
          // Keep the existing page-root selector when it is explicitly addressed.
          const prefix = selectors().astSync(':where(' + scope + ')').nodes[0].nodes;
          if (page) { for (const node of prefix) selector.insertBefore(page, node.clone()); }
          else { selector.prepend(selectors.combinator({value: ' '})); for (const node of [...prefix].reverse()) selector.prepend(node.clone()); }
        })).processSync(rule.selector);
      } catch (error) { diagnostic('error', 'WXSS_SELECTOR', file, rule.source.start.offset, error.message); }
    });
    if (settings.slots) root.walkRules(rule => {
      if (rule.selector.includes('::slotted(') || rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
      const projected = [];
      selectors(tree => tree.each(selector => {
        const child = selector.clone(), nodes = child.nodes;
        let last = -1; nodes.forEach((node,index) => { if (node.type === 'combinator') last = index; });
        const leaf = nodes.slice(last + 1), target = leaf[0];
        const name = target?.type === 'tag' && tags.has(target.value) ? target.value : '';
        const projectedClass = name ? (hostTags[name] || '.weapp-' + name) : target?.type === 'class' ? target.value : '';
        if (last < 0 || !projectedClass || leaf.slice(1).some(node => node.type !== 'pseudo' || node.nodes?.length)) return;
        target.replaceWith(selectors().astSync('::slotted(' + (projectedClass.startsWith('.') || /^[a-z]/i.test(projectedClass) ? projectedClass : '.' + projectedClass) + ')').nodes[0].nodes[0]); projected.push(child.toString());
      })).processSync(rule.selector);
      if (projected.length) rule.after(rule.clone({selector: projected.join(',')}));
    });
    const onlyGlobalTypes = settings.onlyGlobalTypes === true;
    root.walkRules(rule => {
      if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
      try {
        // app.wxss is global. Do not add a page/component owner here; the
        // destination style root and component styleIsolation determine whether
        // the rule can cross a component boundary. This pass only extracts the
        // built-in type rules needed inside a native component root.
        if (onlyGlobalTypes) {
          rule.selector = selectors(tree => tree.each(selector => {
            if (!isGlobalType(selector) && !scopeGlobalTypeAncestor(selector,settings)) selector.remove();
          })).processSync(rule.selector);
          if (!rule.selector) { rule.remove(); return; }
        }
        rule.selector = selectors(tree => tree.walkTags(node => {
          const name = node.value;
          if (name !== 'page' && !tags.has(name) && !customTags.includes(name)) return;
          if (node.parent.parent?.value === '::slotted') {
            // The virtual host projection adapter consumes a single class selector here.
            const projected = hostTags[name] || '.weapp-' + name; node.replaceWith(...selectors().astSync(projected).first.nodes.map(item => item.clone()));
            return;
          }
          // The class tests membership. The always-matching :is() adds only the original type weight.
          if (!tagSelectors.has(name)) tagSelectors.set(name, selectors().astSync(hostTags[name] || '.weapp-' + name).first.nodes);
          const mapped = tagSelectors.get(name).map(node => node.clone());
          mapped[0].spaces.before = node.spaces.before;
          mapped.at(-1).spaces.after = node.spaces.after;
          node.replaceWith(...mapped);
        })).processSync(rule.selector);
      } catch (error) { diagnostic('error', 'WXSS_SELECTOR', file, rule.source.start.offset, error.message); }
    });
    root.walkDecls(declaration => {
      const tree = values(declaration.value);
      if (/^(?:-webkit-)?animation(?:-name)?$/i.test(declaration.prop)) tree.walk(node => { if (['word', 'string'].includes(node.type) && animations.has(node.value)) node.value = animations.get(node.value); });
      tree.walk(node => {
        if (node.type === 'function' && node.value.toLowerCase() === 'url') {
          const url = values.stringify(node.nodes).replace(/^['"]|['"]$/g, '');
          if (!url.startsWith('data:')) {
            const from = origins.get(declaration.source.input) || file;
            const data = asset(url, from, declaration.source.start.offset);
            node.nodes = [{type: 'string', quote: '"', value: data || ''}];
          }
          return false;
        }
        if (node.type === 'word' && /^-?(?:\d+(?:\.\d*)?|\.\d+)rpx$/i.test(node.value)) node.value = rpxUnits.css(parseFloat(node.value));
      });
      declaration.value = tree.toString();
    });
    if(settings.owner)return postcss.parse(owned(root.toString(),settings.owner));
    return root;
  }
  return roots.map(([file,root])=>transform(file,root).toString());
}
function compile(...args){return compileParts(...args).join('\n');}
function externalRules(css,owner,settings){return externalRuleParts([css],owner,settings)[0];}
function externalRuleParts(parts,owner,{sharePageSelectors=false,zeroSpecificityParts=[]}={}) {
  const roots=parts.map(css=>postcss.parse(css)), results=[], frames=new Map(), exports=new Map(), references=new Map();
  function wrap(node,source) {
    for(let parent=source.parent;parent?.type==='atrule';parent=parent.parent)node=parent.clone({nodes:[node]});
    return node.toString();
  }
  for(const root of roots)root.walkAtRules(rule => {
    if(!/keyframes$/i.test(rule.name))return;
    const name=values(rule.params).nodes.find(node=>['word','string'].includes(node.type))?.value;
    if(name!==undefined){frames.set(rule,name);if(!references.has(name))references.set(name,new Set());}
  });
  for(const root of roots)root.walkRules(rule => {
    if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
    const exported=[];
    selectors(tree => tree.each(selector => {
      const nodes = selector.nodes;
      const external=nodes[0]?.type==='class'&&!nodes.slice(1).some(node=>node.type!=='pseudo'||node.nodes?.length);
      // Page class selectors already match the corresponding domestic nodes
      // of a virtual apply-shared component. Keep compound/descendant rules
      // for a separate shadow root too, without turning them into external
      // classes. Null marks a shared-only export in the ordered rule stream.
      const sharedOnly=sharePageSelectors&&!external&&nodes.some(node=>node.type==='class')&&!nodes.some(node=>node.type==='pseudo'&&/^::?host(?:-context)?$|^::slotted$/.test(node.value));
      if(!external&&!sharedOnly)return;
      const name=external?nodes[0].value:null, clone=rule.clone({selector:selector.toString()}), placeholder=external&&nodes.length===1?placeholderClone(rule,name):null;
      clone.walkDecls(declaration => {
        if (/^(?:-webkit-)?animation(?:-name)?$/i.test(declaration.prop)) values(declaration.value).walk(node => {
          if(['word','string'].includes(node.type))references.get(node.value)?.add(name);
        });
      });
      exported.push([name,wrap(clone,rule)]);
      if(placeholder)exported.push([name,wrap(placeholder,rule)]);
    })).processSync(rule.selector);
    if(exported.length)exports.set(rule,exported);
  });
  // A name may have several definitions (including conditional definitions).
  // Export every referenced definition where it originally appeared, with
  // its surrounding @media/@supports intact. Do not insert the last frame
  // next to every animation declaration, which changes when it applies.
  for(const root of roots){
    const result=[];
    root.walk(node=>{
      if(exports.has(node))result.push(...exports.get(node));
      if(frames.has(node)){
        const names=references.get(frames.get(node));
        if(names.size){const text=wrap(node.clone(),node);for(const name of names)result.push([name,text]);}
      }
    });
    const zeroSpecificity=zeroSpecificityParts.includes(results.length);
    results.push(owner?result.map(([name,css])=>[name,owned(css,owner,{zeroSpecificity})]):result);
  }
  return results;
}
function scopeOwnerSelector(selector, markerSelector, marker) {
  // Ownership is a property of the element matched by a rule. Scoping every
  // compound (`.a:scope .b:scope`) made generated WXSS needlessly long and
  // increased the number of selector operations in the browser. The rightmost
  // compound is sufficient: a foreign component element cannot satisfy the
  // target marker, while descendants projected back to the page retain their
  // declaring owner.
  let start = 0;
  for (let index = 0; index < selector.nodes.length; index++) {
    if (selector.nodes[index].type === 'combinator') start = index + 1;
  }
  const compound = selector.nodes.slice(start);
  if (!compound.length || compound.some(node => node.type === 'pseudo' && /^::?host(?:-context)?$|^::slotted$/.test(node.value))) return;
  if (compound.some(node => node.type === 'class' && node.value === markerSelector.slice(1) ||
    node.type === 'pseudo' && node.value === ':where' && node.toString().trim() === `:where(${markerSelector})`)) return;
  const pseudo = compound.find(node => node.type === 'pseudo' && node.value.startsWith('::'));
  if (pseudo) selector.insertBefore(pseudo, marker.clone());
  else selector.insertAfter(compound.at(-1), marker.clone());
}
function owned(css, owner, {zeroSpecificity=false}={}) {
  const root = postcss.parse(css);
  const markerSelector = ownerSelector(owner);
  const marker = selectors().astSync(zeroSpecificity ? `:where(${markerSelector})` : markerSelector).first.first;
  root.walkRules(rule => {
    if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
    rule.selector = selectors(tree => tree.each(selector => scopeOwnerSelector(selector, markerSelector, marker))).processSync(rule.selector);
  });
  return root.toString();
}
return {compile, compileParts, externalRules, externalRuleParts, owned};
}
module.exports = {createStylesheetCompiler};
