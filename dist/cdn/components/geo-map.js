var D=Object.defineProperty;var $=(s,t,e)=>()=>{if(e)throw e[0];try{return s&&(t=s(s=0)),t}catch(r){throw e=[r],r}};var q=(s,t)=>{for(var e in t)D(s,e,{get:t[e],enumerable:!0})};function F(s,t,e){let r=256*Math.pow(2,e),o=s/r*360-180;return{lat:Math.atan(Math.sinh(Math.PI*(1-2*t/r)))*180/Math.PI,lng:o}}function w(s,t,e){let r=256*Math.pow(2,e),o=s*Math.PI/180;return{x:(t+180)/360*r,y:(1-Math.log(Math.tan(o)+1/Math.cos(o))/Math.PI)/2*r}}function H(s,t,e,r,o){let i=o??(typeof devicePixelRatio=="number"?devicePixelRatio:1),n="abc"[Math.abs(e+r)%3];return s.replaceAll("{z}",String(t)).replaceAll("{x}",String(e)).replaceAll("{y}",String(r)).replaceAll("{s}",n).replaceAll("{r}",i>1?"@2x":"")}function A(s,t,e,r,o){let i=o||(v[s]??v.osm).template;return H(i,t,e,r)}var v,M=$(()=>{v={osm:{template:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",origin:"https://tile.openstreetmap.org",credits:[{text:"\xA9 OpenStreetMap contributors",href:"https://www.openstreetmap.org/copyright"}]},"carto-light":{template:"https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",origin:"https://basemaps.cartocdn.com",credits:[{text:"\xA9 OpenStreetMap contributors",href:"https://www.openstreetmap.org/copyright"},{text:"\xA9 CARTO",href:"https://carto.com/attributions"}]},"carto-dark":{template:"https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",origin:"https://basemaps.cartocdn.com",credits:[{text:"\xA9 OpenStreetMap contributors",href:"https://www.openstreetmap.org/copyright"},{text:"\xA9 CARTO",href:"https://carto.com/attributions"}]}}});var _={};q(_,{MapInteraction:()=>C});var C,O=$(()=>{M();C=class{#t;#i;#e;#u;#w;#b;#d;#z;#a=0;#r=0;#n=15;#h=1;#x=19;#p=0;#f=0;#k=0;#S=0;#P=15;#c=0;#s=0;#o=new Map;#v=0;#A=0;#l=new Map;#E=0;#m=0;constructor({host:t,viewport:e,tiles:r,marker:o,lat:i,lng:n,zoom:l,provider:c,tileUrl:h,width:a,height:d,onDeactivate:g,onMove:u}){this.#z=t,this.#t=e,this.#i=r,this.#e=o,this.#u=c,this.#w=h||"",this.#b=g,this.#d=u||(()=>{}),this.#n=l,this.#k=this.#v=i,this.#S=this.#A=n,this.#P=l,this.#c=a,this.#s=d;let b=w(i,n,l);this.#a=b.x,this.#r=b.y,this.#L(),this.#i.replaceChildren(),this.#i.style.transform="",this.#e&&this.#i.appendChild(this.#e),this.#t.addEventListener("pointerdown",this.#R),this.#t.addEventListener("pointermove",this.#_),this.#t.addEventListener("pointerup",this.#$),this.#t.addEventListener("pointercancel",this.#$),this.#t.addEventListener("wheel",this.#F,{passive:!1}),this.#t.addEventListener("keydown",this.#N),this.#g()}get zoom(){return this.#n}get minZoom(){return this.#h}get maxZoom(){return this.#x}get center(){let{lat:t,lng:e}=F(this.#a,this.#r,this.#n);return{lat:+t.toFixed(6),lng:+e.toFixed(6),zoom:this.#n}}zoomBy(t){this.#y(this.#n+t,this.#c/2,this.#s/2)}recenter(){this.#n=this.#P;let t=w(this.#k,this.#S,this.#n);this.#a=t.x,this.#r=t.y,this.#C(),this.#L(),this.#M(),this.#g(),this.#T()}panBy(t,e){this.#a+=t,this.#r+=e,this.#M(),this.#g()}resize(t,e){!t||!e||t===this.#c&&e===this.#s||(this.#c=t,this.#s=e,this.#M(),this.#g())}#L(){this.#p=Math.floor(this.#a/256)*256,this.#f=Math.floor(this.#r/256)*256}#R=t=>{if(!(t.pointerType==="mouse"&&t.button!==0)&&!t.target.closest?.("a, button")){t.preventDefault(),this.#t.focus({preventScroll:!0}),this.#l.set(t.pointerId,{x:t.clientX,y:t.clientY});try{this.#t.setPointerCapture(t.pointerId)}catch{}this.#l.size===1?(this.#E=0,this.#t.setAttribute("data-dragging","")):this.#l.size===2&&(this.#m=this.#O(),this.#E=1/0)}};#_=t=>{let e=this.#l.get(t.pointerId);if(!e)return;let r=t.clientX-e.x,o=t.clientY-e.y;if(e.x=t.clientX,e.y=t.clientY,this.#l.size===1){this.#E+=Math.abs(r)+Math.abs(o),this.panBy(-r,-o);return}if(this.#l.size===2){this.panBy(-r/2,-o/2);let i=this.#O();if(!this.#m){this.#m=i;return}let n=i/this.#m;if(n>=1.5||n<=1/1.5){let l=this.#I();this.#y(this.#n+(n>1?1:-1),l.x,l.y),this.#m=i}}};#$=t=>{if(!this.#l.has(t.pointerId))return;let e=this.#l.size===1;this.#l.delete(t.pointerId);try{this.#t.releasePointerCapture(t.pointerId)}catch{}if(this.#l.size<2&&(this.#m=0),!(this.#l.size>0)){if(this.#t.removeAttribute("data-dragging"),e&&t.type==="pointerup"&&this.#E<5){let r=this.#t.getBoundingClientRect();this.panBy(t.clientX-r.left-this.#c/2,t.clientY-r.top-this.#s/2)}this.#T()}};#O(){let[t,e]=[...this.#l.values()];return t&&e?Math.hypot(t.x-e.x,t.y-e.y):0}#I(){let[t,e]=[...this.#l.values()],r=this.#t.getBoundingClientRect();return{x:(t.x+e.x)/2-r.left,y:(t.y+e.y)/2-r.top}}#F=t=>{t.preventDefault();let e=t.ctrlKey?-t.deltaY*.01:-Math.sign(t.deltaY),r=Math.round(Math.max(this.#h,Math.min(this.#x,this.#n+e)));if(r===this.#n)return;let o=this.#t.getBoundingClientRect();this.#y(r,t.clientX-o.left,t.clientY-o.top)};#N=t=>{if(t.target!==this.#t)return;let e=80,r=null;switch(t.key){case"ArrowLeft":r=[-e,0];break;case"ArrowRight":r=[e,0];break;case"ArrowUp":r=[0,-e];break;case"ArrowDown":r=[0,e];break;case"+":case"=":t.preventDefault(),this.zoomBy(1);return;case"-":case"_":t.preventDefault(),this.zoomBy(-1);return;case"Home":case"0":t.preventDefault(),this.recenter();return;case"Escape":t.preventDefault(),this.#b();return;default:return}t.preventDefault(),this.panBy(r[0],r[1]),this.#T()};#y(t,e,r){if(t=Math.max(this.#h,Math.min(this.#x,t)),t===this.#n)return;let o=this.#a-this.#c/2+e,i=this.#r-this.#s/2+r,n=Math.pow(2,t-this.#n);this.#a=o*n-e+this.#c/2,this.#r=i*n-r+this.#s/2,this.#n=t,this.#C(),this.#M(),this.#L(),this.#g(),this.#T()}#M(){let t=256*Math.pow(2,this.#n),e=(this.#a%t+t)%t;e!==this.#a&&(this.#a=e,this.#C(),this.#L());let r=Math.min(this.#s/2,t/2);this.#r=Math.max(r,Math.min(t-r,this.#r))}#g(){let t=-(this.#a-this.#c/2-this.#p),e=-(this.#r-this.#s/2-this.#f);this.#i.style.transform=`translate(${Math.round(t)}px, ${Math.round(e)}px)`,this.#D(),this.#q(),this.#B()}#D(){let t=this.#n,e=Math.pow(2,t),r=this.#a-this.#c/2,o=this.#r-this.#s/2,i=Math.floor(r/256)-1,n=Math.max(0,Math.floor(o/256)-1),l=Math.ceil((r+this.#c)/256)+1,c=Math.min(e,Math.ceil((o+this.#s)/256)+1);for(let h=n;h<c;h++)for(let a=i;a<l;a++){let d=(a%e+e)%e,g=`${t}/${a}/${h}`;if(this.#o.has(g))continue;let u=document.createElement("img");u.src=A(this.#u,t,d,h,this.#w),u.alt="",u.draggable=!1,u.style.left=`${a*256-this.#p}px`,u.style.top=`${h*256-this.#f}px`,u._wx=a*256,u._wy=h*256,this.#o.set(g,u),this.#i.insertBefore(u,this.#e?.parentNode===this.#i?this.#e:null)}}#q(){let t=this.#a-this.#c/2,e=this.#r-this.#s/2,r=512;for(let[o,i]of this.#o){let n=i._wx??0,l=i._wy??0;(n+256<t-r||n>t+this.#c+r||l+256<e-r||l>e+this.#s+r)&&(i.remove(),this.#o.delete(o))}}#B(){if(!this.#e)return;let t=w(this.#v,this.#A,this.#n),e=this.#e.offsetWidth||32,r=256*Math.pow(2,this.#n),o=t.x;for(;o-this.#a>r/2;)o-=r;for(;this.#a-o>r/2;)o+=r;this.#e.style.top=`${Math.round(t.y-this.#f-e)}px`,this.#e.style.left=`${Math.round(o-this.#p-e/2)}px`,this.#e.style.transform="none"}#T(){let t=this.center;this.#z.dispatchEvent(new CustomEvent("geo-map:move",{bubbles:!0,detail:t})),this.#d(t)}#C(){for(let t of this.#o.values())t.remove();this.#o.clear()}destroy(){this.#t.removeEventListener("pointerdown",this.#R),this.#t.removeEventListener("pointermove",this.#_),this.#t.removeEventListener("pointerup",this.#$),this.#t.removeEventListener("pointercancel",this.#$),this.#t.removeEventListener("wheel",this.#F),this.#t.removeEventListener("keydown",this.#N),this.#t.removeAttribute("data-dragging"),this.#l.clear(),this.#C()}}});function j(s,t){for(let e=s;e&&e!==HTMLElement.prototype;e=Object.getPrototypeOf(e)){let r=Object.getOwnPropertyDescriptor(e,t);if(r)return r.get||r.set?r:null}return null}var S=class extends HTMLElement{#t=[];#i=new Set;#e;#u=null;constructor(){super(),this.hasAttribute("data-upgraded")&&this.removeAttribute("data-upgraded"),this.#w()}#w(){let t=Object.keys(this);if(t.length===0)return;let e=this,r=Object.getPrototypeOf(this);for(let o of t){let i=j(r,o);if(!i)continue;let n=e[o];delete e[o],i.set&&(this.#u??=new Map).set(o,n)}}#b(){let t=this.#u;if(!t)return;this.#u=null;let e=this;for(let[r,o]of t)try{e[r]=o}catch(i){console.warn(`[${this.localName}] "${r}" was set before the element was defined and could not be applied.`,i)}}connectedCallback(){if(!this.hasAttribute("data-upgraded")){if(this.setup()===!1){this._clearListeners();return}this.setAttribute("data-upgraded",""),this.#b(),queueMicrotask(()=>{this.isConnected&&this.dispatchEvent(new CustomEvent(`${this.localName}:upgraded`,{bubbles:!0}))})}}disconnectedCallback(){this._clearListeners(),this.removeAttribute("data-upgraded"),this.teardown()}_clearListeners(){for(let t of this.#t)t();if(this.#t=[],this.#i.size>0){for(let t of this.#i)typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(t);this.#i.clear()}}listen(t,e,r,o){t.addEventListener(e,r,o),this.#t.push(()=>t.removeEventListener(e,r,o))}raf(t){let e=0,r=!1;return e=requestAnimationFrame(o=>{r=!0,this.#i.delete(e),this.isConnected&&t(o)}),r||this.#i.add(e),e}cancelRaf(t){t!=null&&this.#i.delete(t)&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(t)}_reinit(){if(this._clearListeners(),this.teardown(),this.removeAttribute("data-upgraded"),!!this.isConnected){if(this.setup()===!1){this._clearListeners();return}this.setAttribute("data-upgraded",""),this.#b()}}setup(){}teardown(){}setState(t,e){if(!this.#e){if(typeof this.attachInternals!="function")return;try{this.#e=this.attachInternals()}catch{return}}let r=this.#e?.states;if(r)try{e?r.add(t):r.delete(t)}catch{try{let o=`--${t}`;e?r.add(o):r.delete(o)}catch{}}}_adoptInternals(t){this.#e||(this.#e=t)}#d(){return this.constructor.formAssociated&&this.#e?this.#e:null}get validity(){return this.#d()?.validity}get validationMessage(){return this.#d()?.validationMessage??""}get willValidate(){return this.#d()?.willValidate??!1}get form(){return this.#d()?.form??null}checkValidity(){return this.#d()?.checkValidity()??!0}reportValidity(){return this.#d()?.reportValidity()??!0}};var T=`
:host {
  display: block;
  position: relative;
  overflow: hidden;
  height: var(--geo-map-height, 300px);
  border-radius: var(--geo-map-border-radius, 0.5rem);
  /* Loading-state placeholder gradient \u2014 derived from VB surface tokens
     so it shifts with the active theme rather than freezing on grey. */
  background: linear-gradient(
    135deg,
    var(--color-surface-raised, #e8e8e8) 0%,
    var(--color-surface-sunken, var(--color-border, #d0d0d0)) 100%
  );
  color-scheme: light dark;
}

[part="container"] {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

/* Stationary viewport (focus target in interactive mode); the tiles layer
   inside it is translated. Tiles are always physically laid out (a map
   is not mirrored in RTL). */
[part="viewport"] {
  position: absolute;
  inset: 0;
  overflow: hidden;
  direction: ltr;
}

[part="viewport"]:focus-visible {
  outline: 2px solid var(--color-interactive, var(--color-primary, Highlight));
  outline-offset: -4px;
}

[part="tiles"] {
  position: absolute;
  top: 0;
  left: 0;
}

[part="tiles"] img {
  position: absolute;
  display: block;
  width: 256px;
  height: 256px;
  max-width: none;
  -webkit-user-drag: none;
  user-select: none;
}

/* Marker \u2014 fill follows marker-color (validated, set as --_marker-color),
   then --geo-map-marker-color, then the theme's error/danger token. */
[part="marker"] {
  position: absolute;
  top: 50%;
  left: 50%;
  width: var(--geo-map-marker-size, 32px);
  height: var(--geo-map-marker-size, 32px);
  transform: translate(-50%, -100%);
  filter: drop-shadow(0 2px 4px rgb(0 0 0 / 0.3));
  pointer-events: none;
  z-index: 2;
}

[part="marker"] svg {
  display: block;
  width: 100%;
  height: 100%;
}

[part="marker"] .pin {
  fill: var(--_marker-color, var(--geo-map-marker-color, var(--color-error, #c0392b)));
}

[part="marker"] .dot {
  fill: var(--geo-map-marker-dot-color, #fff);
  opacity: 0.9;
}

/* Caption (slot projection). Translucent surface over the map; uses
   light-dark() so the pair switches automatically with the page's
   resolved color-scheme (driven by VB tokens). */
[part="caption"] {
  position: absolute;
  inset-block-end: 0;
  inset-inline: 0;
  background: var(--geo-map-caption-bg, light-dark(rgb(255 255 255 / 0.9), rgb(0 0 0 / 0.75)));
  color: var(--geo-map-caption-color, var(--color-text, light-dark(#1a1a1a, #e0e0e0)));
  padding: var(--geo-map-caption-padding, 0.5rem 0.75rem);
  font-size: 0.875rem;
  /* Above the activation overlay so links in the caption stay usable */
  z-index: 6;
}

[part="container"]:not([data-caption]) [part="caption"] {
  display: none;
}

/* Attribution \u2014 translucent surface over the map; same pattern as caption */
[part="attribution"] {
  position: absolute;
  inset-block-end: 0;
  inset-inline-end: 0;
  padding: 2px 5px;
  font-size: var(--geo-map-attribution-font-size, 0.625rem);
  background: var(--geo-map-attribution-bg, light-dark(rgb(255 255 255 / 0.7), rgb(0 0 0 / 0.6)));
  color: var(--geo-map-attribution-color, var(--color-text, light-dark(#333, #ddd)));
  z-index: 7;
  line-height: 1.4;
}

[part="attribution"][hidden] {
  display: none;
}

[part="attribution"] a {
  color: inherit;
  text-decoration: none;
}

[part="attribution"] a:hover,
[part="attribution"] a:focus-visible {
  text-decoration: underline;
}

/* When caption is present, shift attribution above it */
[part="container"][data-caption] [part="attribution"] {
  inset-block-end: auto;
  inset-block-start: 0;
}

/* Overlay \u2014 the whole surface is the activation target; faded in on
   hover/focus for mouse users, always visible on touch (no hover). */
[part="overlay"] {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  align-items: center;
  justify-content: center;
  padding: 3rem 1rem 1rem;
  text-align: center;
  background: var(--geo-map-overlay-bg, rgb(0 0 0 / 0.35));
  color: var(--geo-map-overlay-color, var(--color-text-inverted, #fff));
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.2s ease;
}

[part="overlay"]:hover,
[part="overlay"]:focus-within,
[part="container"][data-consent] [part="overlay"] {
  opacity: 1;
}

@media (hover: none) {
  [part="overlay"] {
    opacity: 1;
    background: transparent;
  }

}

[part="activate"] {
  background: var(--geo-map-activate-bg, rgb(0 0 0 / 0.6));
  border: none;
  border-radius: 999px;
  padding: 0.5rem 1rem;
  color: inherit;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}

[part="activate"]:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 4px;
}

[part="consent-note"] {
  margin: 0;
  font-size: 0.75rem;
}

/* Consent placeholder \u2014 no tiles yet; keep the overlay readable */
[part="container"][data-consent] [part="overlay"] {
  background: var(--geo-map-consent-bg, light-dark(rgb(255 255 255 / 0.6), rgb(0 0 0 / 0.5)));
  color: var(--geo-map-consent-color, var(--color-text, light-dark(#1a1a1a, #e0e0e0)));
}

[part="container"][data-consent] [part="activate"] {
  background: var(--color-interactive, var(--color-primary, #1a5fb4));
  color: var(--color-text-on-interactive, var(--color-text-inverted, #fff));
}

[part="container"][data-consent] [part="marker"] {
  display: none;
}

[part="container"][data-consent][data-caption] [part="overlay"] {
  padding-block-end: 4rem;
}

/* On-screen controls (interactive mode) */
[part="controls"] {
  position: absolute;
  inset-block-start: 0.5rem;
  inset-inline-start: 0.5rem;
  z-index: 6;
  display: none;
  flex-direction: column;
  gap: 2px;
}

[part="container"][data-active] [part="controls"] {
  display: flex;
}

[part~="control"] {
  min-inline-size: 2.75rem;
  min-block-size: 2.75rem;
  display: grid;
  place-items: center;
  padding: 0 0.5rem;
  border: 1px solid var(--color-border, rgb(0 0 0 / 0.2));
  border-radius: var(--radius-s, 0.25rem);
  background: var(--color-surface, light-dark(#fff, #1e1e1e));
  color: var(--color-text, light-dark(#1a1a1a, #e0e0e0));
  font: inherit;
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}

[part~="control"]:hover {
  background: var(--color-surface-raised, light-dark(#f2f2f2, #2a2a2a));
}

[part~="control"]:focus-visible {
  outline: 2px solid var(--color-interactive, var(--color-primary, Highlight));
  outline-offset: 1px;
}

[part~="control"]:disabled {
  opacity: 0.5;
  cursor: default;
}

/* Interactive mode */
[part="container"][data-active] [part="viewport"] {
  cursor: grab;
  touch-action: none;
}

[part="container"][data-active] [part="viewport"][data-dragging] {
  cursor: grabbing;
}

[part="container"][data-active] [part="overlay"] {
  display: none;
}

/* Visually hidden live region */
[part="status"] {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

/* Reduced motion \u2014 disable transitions */
@media (prefers-reduced-motion: reduce) {
  [part="overlay"] {
    transition: none;
  }
}

/* Error state */
[part="container"][data-state="error"] [part="tiles"] {
  display: none;
}

[part="container"][data-state="error"]::after {
  content: attr(data-error);
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-muted, #666);
  font-size: 0.875rem;
  text-align: center;
  padding: 1rem;
}

@media (forced-colors: active) {
  [part~="control"],
  [part="activate"] {
    border: 1px solid ButtonText;
  }
}
`,x=null;function P(s){if("adoptedStyleSheets"in s&&typeof CSSStyleSheet=="function"&&"replaceSync"in CSSStyleSheet.prototype)return x||(x=new CSSStyleSheet,x.replaceSync(T)),s.adoptedStyleSheets.includes(x)||(s.adoptedStyleSheets=[...s.adoptedStyleSheets,x]),null;let t=document.createElement("style");return t.textContent=T,t}M();var tt=typeof window<"u"&&typeof window.matchMedia=="function"?window.matchMedia("(prefers-reduced-motion: reduce)"):{matches:!1};var B=new Map;function R(s,t,e={}){let r=e.priority??10,o={impl:t,bundle:e.bundle,contract:e.contract,priority:r},i=B.get(s);if(customElements.get(s)){if(!i||i.priority>=r){i&&i.priority===r&&i.impl!==t&&console.warn(`[VB Bundle] Tag <${s}> already registered by "${i.bundle}" (priority ${i.priority}). Skipping "${e.bundle}".`);return}console.warn(`[VB Bundle] Tag <${s}> defined by "${i.bundle}" cannot be replaced (customElements.define is permanent). "${e.bundle}" has higher priority but arrived late.`);return}if(i&&i.priority>=r){i.priority===r&&console.warn(`[VB Bundle] Tag <${s}> already registered by "${i.bundle}". Skipping "${e.bundle}" (first wins at equal priority).`);return}B.set(s,o),customElements.define(s,t)}var z="http://www.w3.org/2000/svg",V={map:"Map","map-of":"Map of {name}",activate:"Activate interactive map",consent:"Load map","consent-note":"Loads map images from {host}","zoom-in":"Zoom in","zoom-out":"Zoom out",recenter:"Recenter map",exit:"Exit map",controls:"Map controls",instructions:"Drag or use the arrow keys to pan. Click a point to centre on it. Pinch, scroll, or press plus and minus to zoom. Home recentres. Escape exits.",moved:"Map centred on {lat}, {lng}, zoom {zoom}","error-coords":"Map location unavailable","error-tiles":"Map images failed to load"},U=0;function W(){let s=document.createElement("div");s.setAttribute("part","marker"),s.setAttribute("aria-hidden","true");let t=document.createElementNS(z,"svg");t.setAttribute("viewBox","0 0 24 36"),t.setAttribute("focusable","false");let e=document.createElementNS(z,"path");e.setAttribute("class","pin"),e.setAttribute("d","M12 0C5.373 0 0 5.373 0 12c0 9 12 24 12 24s12-15 12-24C24 5.373 18.627 0 12 0z");let r=document.createElementNS(z,"circle");return r.setAttribute("class","dot"),r.setAttribute("cx","12"),r.setAttribute("cy","12"),r.setAttribute("r","5"),t.append(e,r),s.append(t),s}function p(s,t={},e){let r=document.createElement(s);for(let[o,i]of Object.entries(t))r.setAttribute(o,i);return e!=null&&(r.textContent=e),r}function N(s){return!s||typeof s!="string"?!1:typeof CSS<"u"&&CSS.supports("color",s)}var L=class extends S{static get observedAttributes(){return["lat","lng","zoom","marker","marker-color","provider","tile-url","interactive","static-only","src","place","label","attribution","attribution-href","loading"]}#t=null;#i=null;#e=0;#u=!1;#w=!1;#b=!1;#d=!1;#z=!1;#a=`geo-map-${++U}`;#r=null;#n="";#h=new Map;#x="";#p=null;#f=0;#k=null;#S=null;#P=()=>this.#F();#c=0;#s="osm";constructor(){super(),this.attachShadow({mode:"open"})}get lat(){return parseFloat(this.getAttribute("lat")??"")}get lng(){return parseFloat(this.getAttribute("lng")??"")}get zoom(){let t=parseInt(this.getAttribute("zoom")??"",10);return t>=1&&t<=19?t:15}get showMarker(){return this.getAttribute("marker")!=="false"}get markerColor(){let t=this.getAttribute("marker-color");return N(t)?t:""}get provider(){let t=this.getAttribute("provider");return t&&(t in v||t==="carto-auto")?t:"osm"}get tileUrl(){return this.getAttribute("tile-url")||""}get interactive(){let t=this.getAttribute("interactive");return t==="eager"||t==="none"?t:"click"}get staticOnly(){return this.hasAttribute("static-only")}get loading(){let t=this.getAttribute("loading");return t==="eager"||t==="consent"?t:"lazy"}get active(){return this.#t!==null}#o(t,e={}){return(this.getAttribute(`data-label-${t}`)??V[t]??"").replace(/\{(\w+)\}/g,(o,i)=>i in e?String(e[i]):o)}get#v(){return this.interactive!=="none"&&!this.staticOnly}get#A(){return this.loading==="consent"&&!this.#w}#l(){let t=this.provider;if(t!=="carto-auto")return t;let e=this.closest("[data-mode]")?.getAttribute("data-mode");return e==="dark"?"carto-dark":e==="light"?"carto-light":window.matchMedia?.("(prefers-color-scheme: dark)").matches?"carto-dark":"carto-light"}#E(){if(this.tileUrl)try{return new URL(this.tileUrl.replace(/\{s\}/g,"a"),location.href).origin}catch{return""}return(v[this.#s]??v.osm).origin}#m(){let t=parseFloat(this.getAttribute("lat")??""),e=parseFloat(this.getAttribute("lng")??"");if(!isNaN(t)&&!isNaN(e))return{lat:t,lng:e};let r=this.getAttribute("src");if(r){let l=this.#L(r);if(l)return l}let o=this.querySelector("address[data-lat][data-lng]");if(o){let l=parseFloat(o.dataset.lat??""),c=parseFloat(o.dataset.lng??"");if(!isNaN(l)&&!isNaN(c))return{lat:l,lng:c}}let i=this.getAttribute("place");if(i){let l=this.#R(i);if(l)return l}let n=document.querySelector('meta[name="geo.position"]');if(n){let c=(n.getAttribute("content")||"").split(";");if(c.length===2){let h=parseFloat(c[0]),a=parseFloat(c[1]);if(!isNaN(h)&&!isNaN(a))return{lat:h,lng:a}}}return null}#L(t){let e=document.getElementById(t);if(!e)return null;if(e.tagName==="ADDRESS"&&e.dataset.lat&&e.dataset.lng){let r=parseFloat(e.dataset.lat),o=parseFloat(e.dataset.lng);if(!isNaN(r)&&!isNaN(o))return{lat:r,lng:o}}return e.tagName==="SCRIPT"&&e.type==="application/ld+json"?this.#_(e):null}#R(t){let e=document.querySelectorAll('script[type="application/ld+json"]');for(let r of e)try{let o=JSON.parse(r.textContent);if(o.name===t){let i=o.geo;if(i){let n=parseFloat(i.latitude),l=parseFloat(i.longitude);if(!isNaN(n)&&!isNaN(l))return{lat:n,lng:l}}}}catch{}return null}#_(t){try{let r=JSON.parse(t.textContent).geo;if(r){let o=parseFloat(r.latitude),i=parseFloat(r.longitude);if(!isNaN(o)&&!isNaN(i))return{lat:o,lng:i}}}catch{}return null}#$(){let t=i=>(i||"").replace(/\s+/g," ").trim(),e=t(this.getAttribute("label"));if(e)return e;let r=t(this.querySelector("address")?.textContent),o=this.getAttribute("src");if(!r&&o){let i=document.getElementById(o);if(i?.tagName==="ADDRESS")r=t(i.textContent);else if(i?.tagName==="SCRIPT")try{r=t(JSON.parse(i.textContent||"").name)}catch{}}return r||(r=t(this.getAttribute("place"))),r?this.#o("map-of",{name:r}):this.#o("map")}setup(){if(this.#e++,this.#s=this.#l(),this.render(),this.#O(),this.#I(),this.#M(),this.interactive==="eager"&&!this.#b&&this.#v&&!this.#A&&this.#r){let t=this.#e;this.raf(()=>{t===this.#e&&this.#B({focus:!1})})}}attributeChangedCallback(t,e,r){e===r||this.#u||!this.isConnected||!this.hasAttribute("data-upgraded")||this._reinit()}teardown(){this.#e++,this.#i=null,this.#t&&(this.#t.destroy(),this.#t=null,this.setState("active",!1)),this.#p?.disconnect(),this.#p=null,this.cancelRaf(this.#f),this.#f=0,this.#k?.disconnect(),this.#k=null,this.#S?.removeEventListener("change",this.#P),this.#S=null,clearTimeout(this.#c)}#O(){typeof ResizeObserver=="function"&&(this.#p=new ResizeObserver(()=>{this.cancelRaf(this.#f),this.#f=this.raf(()=>this.#M())}),this.#p.observe(this))}#I(){this.provider!=="carto-auto"||this.tileUrl||(this.#k=new MutationObserver(()=>this.#F()),this.#k.observe(document.documentElement,{attributes:!0,attributeFilter:["data-mode"]}),this.#S=window.matchMedia?.("(prefers-color-scheme: dark)")??null,this.#S?.addEventListener("change",this.#P))}#F(){this.#l()!==this.#s&&this._reinit()}get data(){return{lat:isNaN(this.lat)?void 0:this.lat,lng:isNaN(this.lng)?void 0:this.lng,zoom:this.zoom,marker:this.showMarker,markerColor:this.markerColor}}set data(t){if(!t||typeof t!="object")return;let e=this.data,r={...e};if(t.lat!=null&&!isNaN(Number(t.lat))&&(r.lat=Number(t.lat)),t.lng!=null&&!isNaN(Number(t.lng))&&(r.lng=Number(t.lng)),t.zoom!=null&&!isNaN(Number(t.zoom))&&(r.zoom=Number(t.zoom)),t.marker!=null&&(r.marker=!!t.marker),"markerColor"in t&&(N(t.markerColor)?r.markerColor=t.markerColor:t.markerColor||(r.markerColor="")),!(r.lat===e.lat&&r.lng===e.lng&&r.zoom===e.zoom&&r.marker===e.marker&&r.markerColor===e.markerColor)){this.#u=!0;try{r.lat!==e.lat&&this.setAttribute("lat",String(r.lat)),r.lng!==e.lng&&this.setAttribute("lng",String(r.lng)),r.zoom!==e.zoom&&this.setAttribute("zoom",String(r.zoom)),r.marker!==e.marker&&this.setAttribute("marker",r.marker?"true":"false"),r.markerColor!==e.markerColor&&(r.markerColor?this.setAttribute("marker-color",r.markerColor):this.removeAttribute("marker-color"))}finally{this.#u=!1}this.hasAttribute("data-upgraded")&&this._reinit(),this.dispatchEvent(new CustomEvent("geo-map:data-changed",{detail:{data:this.data,source:"property"},bubbles:!0,composed:!0}))}}get markers(){let t=this.#m();return t?[{lat:t.lat,lng:t.lng,color:this.markerColor}]:[]}render(){let t=this.shadowRoot,e=P(t);this.removeAttribute("data-ready"),this.#z=!1,this.#h=new Map,this.#x="",this.#r=this.#m(),this.#n=this.#$();let r=this.#r!==null,o=r&&this.#A,i=p("div",{part:"container"}),n=p("div",{part:"viewport",role:"img","aria-label":this.#n});if(n.append(p("div",{part:"tiles"})),this.showMarker&&r){let a=W();this.markerColor&&a.style.setProperty("--_marker-color",this.markerColor),n.append(a)}if(i.append(n),o){i.setAttribute("data-consent","");let a=p("div",{part:"overlay"}),d=p("button",{part:"activate",type:"button"},this.#o("consent")),g=this.#E().replace(/^https?:\/\//,""),u=p("p",{part:"consent-note"},this.#o("consent-note",{host:g}));a.append(d,u),a.addEventListener("click",()=>this.#D());let b=()=>this.#q();a.addEventListener("pointerenter",b,{once:!0}),d.addEventListener("focus",b,{once:!0}),i.append(a)}else if(r&&this.#v){let a=p("div",{part:"overlay"});a.append(p("button",{part:"activate",type:"button"},this.#o("activate"))),a.addEventListener("click",()=>this.#B({focus:!0})),i.append(a)}if(r&&this.#v){let a=p("div",{part:"controls",role:"group","aria-label":this.#o("controls")}),d=[["zoom-in","+",this.#o("zoom-in"),()=>this.#t?.zoomBy(1)],["zoom-out","\u2212",this.#o("zoom-out"),()=>this.#t?.zoomBy(-1)],["recenter","\u2316",this.#o("recenter"),()=>this.#t?.recenter()],["exit","\u2715",this.#o("exit"),()=>this.#C()]];for(let[g,u,b,k]of d){let m=p("button",{part:`control ${g}`,type:"button","aria-label":b,title:b},u);m.addEventListener("click",k),a.append(m)}i.append(a)}let l=p("div",{part:"caption"}),c=p("slot");l.append(c),i.append(l);let h=()=>{let a=c.assignedNodes().some(d=>d.nodeType===1||(d.textContent||"").trim());i.toggleAttribute("data-caption",a)};c.addEventListener("slotchange",h),i.toggleAttribute("data-caption",[...this.childNodes].some(a=>a.nodeType===1&&!a.hasAttribute("slot")||a.nodeType===3&&(a.textContent||"").trim())),i.append(this.#N()),i.append(p("p",{part:"instructions",id:`${this.#a}-help`,hidden:""},this.#o("instructions"))),i.append(p("p",{part:"status",role:"status","aria-live":"polite"})),t.replaceChildren(...e?[e]:[],i),r||this.handleError("Missing or invalid lat/lng coordinates",this.#o("error-coords"))}#N(){let t=p("div",{part:"attribution"}),e=p("slot",{name:"attribution"}),r;if(this.tileUrl){let i=(this.getAttribute("attribution")||"").trim(),n=this.getAttribute("attribution-href")||"";r=i?[{text:i,href:n}]:[]}else r=(v[this.#s]??v.osm).credits;r.forEach((i,n)=>{n&&e.append(document.createTextNode(" "));let l="";if(i.href)try{let c=new URL(i.href,location.href);(c.protocol==="https:"||c.protocol==="http:")&&(l=c.href)}catch{}e.append(l?p("a",{href:l,target:"_blank",rel:"noopener noreferrer"},i.text):p("span",{},i.text))});let o=()=>{t.hidden=r.length===0&&e.assignedNodes().length===0};return e.addEventListener("slotchange",o),t.hidden=r.length===0&&!this.querySelector(':scope > [slot="attribution"]'),t.append(e),t}#y(){let t=this.shadowRoot;return{container:t.querySelector('[part="container"]'),viewport:t.querySelector('[part="viewport"]'),tiles:t.querySelector('[part="tiles"]'),marker:t.querySelector('[part="marker"]'),status:t.querySelector('[part="status"]')}}#M(){let t=this.clientWidth,e=this.clientHeight;if(this.#t){this.#t.resize(t,e);return}if(!this.#r||this.#A||!t||!e)return;let r=`${t}x${e}`;r!==this.#x&&(this.#x=r,this.loadTiles(t,e))}loadTiles(t=this.clientWidth,e=this.clientHeight){let{tiles:r}=this.#y();if(!r||!this.#r||!t||!e)return;let o=this.zoom,{lat:i,lng:n}=this.#r,l=w(i,n,o),c=Math.pow(2,o),h=l.x-t/2,a=l.y-e/2,d=Math.floor(h/256),g=Math.floor((h+t-1)/256),u=Math.max(0,Math.floor(a/256)),b=Math.min(c-1,Math.floor((a+e-1)/256));r.style.transform=`translate(${Math.round(d*256-h)}px, ${Math.round(u*256-a)}px)`;let k=new Set;for(let m=u;m<=b;m++)for(let y=d;y<=g;y++){let E=`${y}/${m}`;k.add(E);let f=this.#h.get(E);if(!f){let I=(y%c+c)%c;f=document.createElement("img"),f.alt="",f.loading=this.loading==="eager"?"eager":"lazy",f.decoding="async",f.draggable=!1,f.addEventListener("load",()=>this.#g()),f.addEventListener("error",()=>this.#g()),f.src=A(this.#s,o,I,m,this.tileUrl),this.#h.set(E,f),r.append(f)}f.style.left=`${(y-d)*256}px`,f.style.top=`${(m-u)*256}px`}for(let[m,y]of this.#h)k.has(m)||(y.remove(),this.#h.delete(m));this.#g()}#g(){if(this.#z||this.#t||!this.#r||this.#h.size===0)return;let t=[...this.#h.values()];if(t.every(e=>e.complete)){if(this.#z=!0,t.every(e=>e.naturalWidth===0)){this.handleError("Failed to load map tiles",this.#o("error-tiles"));return}this.setAttribute("data-ready",""),this.dispatchEvent(new CustomEvent("geo-map:ready",{bubbles:!0,detail:{lat:this.#r.lat,lng:this.#r.lng,zoom:this.zoom}}))}}#D(){this.#w=!0,this._reinit(),this.#v&&this.#B({focus:!0})}#q(){if(this.#d)return;this.#d=!0;let t=this.#E();if(!t||t===location.origin||document.head.querySelector(`link[rel~="preconnect" i][href="${CSS.escape(t)}"]`))return;let e=document.createElement("link");e.rel="preconnect",e.href=t,document.head.appendChild(e)}#B({focus:t=!0}={}){if(this.#t)return Promise.resolve();if(this.#i)return this.#i;if(!this.#r||!this.#v||this.#A)return Promise.resolve();let e=this.#e,r=(async()=>{let{MapInteraction:o}=await Promise.resolve().then(()=>(O(),_));if(!this.isConnected||e!==this.#e||this.#t||!this.#r)return;let{container:i,viewport:n,tiles:l,marker:c}=this.#y();if(!i||!n||!l)return;for(let d of this.#h.values())d.remove();this.#h.clear(),i.setAttribute("data-active",""),n.setAttribute("role","region"),n.setAttribute("aria-roledescription","map"),n.setAttribute("aria-describedby",`${this.#a}-help`),n.setAttribute("tabindex","0"),this.setState("active",!0);let{lat:h,lng:a}=this.#r;this.#t=new o({host:this,viewport:n,tiles:l,marker:c,lat:h,lng:a,zoom:this.zoom,provider:this.#s,tileUrl:this.tileUrl,width:this.clientWidth,height:this.clientHeight,onDeactivate:()=>this.#C(),onMove:d=>this.#T(d)}),t&&n.focus({preventScroll:!0}),this.dispatchEvent(new CustomEvent("geo-map:activate",{bubbles:!0,detail:{lat:h,lng:a,zoom:this.zoom}}))})();return this.#i=r,r.finally(()=>{this.#i===r&&(this.#i=null)}),r}#T(t){clearTimeout(this.#c),this.#c=window.setTimeout(()=>{let{status:e}=this.#y();e&&(e.textContent=this.#o("moved",{lat:t.lat.toFixed(4),lng:t.lng.toFixed(4),zoom:t.zoom}))},400)}#C(){if(!this.#t)return;let t=!!this.shadowRoot?.activeElement;this.#b=!0,this._reinit(),t&&this.shadowRoot?.querySelector('[part="activate"]')?.focus()}handleError(t,e=t){let{container:r}=this.#y();r&&(r.setAttribute("data-state","error"),r.setAttribute("data-error",e)),this.dispatchEvent(new CustomEvent("geo-map:error",{bubbles:!0,detail:{message:t}}))}};R("geo-map",L);export{L as GeoMap};
//# sourceMappingURL=geo-map.js.map
