var O=typeof window<"u"&&typeof window.matchMedia=="function"?window.matchMedia("(prefers-reduced-motion: reduce)"):{matches:!1};var w=new Map;function k(n,t,e={}){let r=e.priority??10,i={impl:t,bundle:e.bundle,contract:e.contract,priority:r},s=w.get(n);if(customElements.get(n)){if(!s||s.priority>=r){s&&s.priority===r&&s.impl!==t&&console.warn(`[VB Bundle] Tag <${n}> already registered by "${s.bundle}" (priority ${s.priority}). Skipping "${e.bundle}".`);return}console.warn(`[VB Bundle] Tag <${n}> defined by "${s.bundle}" cannot be replaced (customElements.define is permanent). "${e.bundle}" has higher priority but arrived late.`);return}if(s&&s.priority>=r){s.priority===r&&console.warn(`[VB Bundle] Tag <${n}> already registered by "${s.bundle}". Skipping "${e.bundle}" (first wins at equal priority).`);return}w.set(n,i),customElements.define(n,t)}function L(n,t){for(let e=n;e&&e!==HTMLElement.prototype;e=Object.getPrototypeOf(e)){let r=Object.getOwnPropertyDescriptor(e,t);if(r)return r.get||r.set?r:null}return null}var l=class extends HTMLElement{#t=[];#r=new Set;#e;#o=null;constructor(){super(),this.hasAttribute("data-upgraded")&&this.removeAttribute("data-upgraded"),this.#l()}#l(){let t=Object.keys(this);if(t.length===0)return;let e=this,r=Object.getPrototypeOf(this);for(let i of t){let s=L(r,i);if(!s)continue;let o=e[i];delete e[i],s.set&&(this.#o??=new Map).set(i,o)}}#u(){let t=this.#o;if(!t)return;this.#o=null;let e=this;for(let[r,i]of t)try{e[r]=i}catch(s){console.warn(`[${this.localName}] "${r}" was set before the element was defined and could not be applied.`,s)}}connectedCallback(){if(!this.hasAttribute("data-upgraded")){if(this.setup()===!1){this._clearListeners();return}this.setAttribute("data-upgraded",""),this.#u(),queueMicrotask(()=>{this.isConnected&&this.dispatchEvent(new CustomEvent(`${this.localName}:upgraded`,{bubbles:!0}))})}}disconnectedCallback(){this._clearListeners(),this.removeAttribute("data-upgraded"),this.teardown()}_clearListeners(){for(let t of this.#t)t();if(this.#t=[],this.#r.size>0){for(let t of this.#r)typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(t);this.#r.clear()}}listen(t,e,r,i){t.addEventListener(e,r,i),this.#t.push(()=>t.removeEventListener(e,r,i))}raf(t){let e=0,r=!1;return e=requestAnimationFrame(i=>{r=!0,this.#r.delete(e),this.isConnected&&t(i)}),r||this.#r.add(e),e}cancelRaf(t){t!=null&&this.#r.delete(t)&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(t)}_reinit(){if(this._clearListeners(),this.teardown(),this.removeAttribute("data-upgraded"),!!this.isConnected){if(this.setup()===!1){this._clearListeners();return}this.setAttribute("data-upgraded",""),this.#u()}}setup(){}teardown(){}setState(t,e){if(!this.#e){if(typeof this.attachInternals!="function")return;try{this.#e=this.attachInternals()}catch{return}}let r=this.#e?.states;if(r)try{e?r.add(t):r.delete(t)}catch{try{let i=`--${t}`;e?r.add(i):r.delete(i)}catch{}}}_adoptInternals(t){this.#e||(this.#e=t)}#s(){return this.constructor.formAssociated&&this.#e?this.#e:null}get validity(){return this.#s()?.validity}get validationMessage(){return this.#s()?.validationMessage??""}get willValidate(){return this.#s()?.willValidate??!1}get form(){return this.#s()?.form??null}checkValidity(){return this.#s()?.checkValidity()??!0}reportValidity(){return this.#s()?.reportValidity()??!0}};function c(n){return p(n&&n.closest("[lang]")?.lang||(typeof document<"u"?document.documentElement?.lang:"")||(typeof navigator<"u"?navigator.language:"")||"en")}function p(n,t="en-US"){try{if(n)return Intl.getCanonicalLocales(n),n}catch{}try{return Intl.getCanonicalLocales(t),t}catch{return"en-US"}}var $=64;function x(n,t,e){let r=n.get(t);if(r!==void 0)return r;let i=e();if(n.size>=$){let s=n.keys().next().value;s!==void 0&&n.delete(s)}return n.set(t,i),i}function A(n,t){if(!t)return n;let e=t,r=Object.keys(e).filter(i=>e[i]!==void 0).sort();return r.length?`${n}|${r.map(i=>`${i}=${String(e[i])}`).join("&")}`:n}var I=new Map;var z=new Map;function u(n,t){let e=p(n??c());return x(I,A(e,t),()=>new Intl.NumberFormat(e,t))}function S(n,t){let e=Number.isFinite(n)&&n>0?Math.floor(n):0,r=Math.floor(e/3600),i=Math.floor(e%3600/60),s=e%60,o=p(t??c()),a=u(o,{useGrouping:!1}),v=Intl.DurationFormat;if(v)try{let _=x(z,A(o,{style:"digital",hoursDisplay:"auto"}),()=>new v(o,{style:"digital",hoursDisplay:"auto"})).formatToParts({hours:r,minutes:i,seconds:s}),g=!0;return _.map(f=>g&&f.type==="integer"?(g=!1,a.format(f.unit==="hour"?r:i)):f.value).join("")}catch{}let M=a.format(0),h=y=>a.format(y).padStart(2,M);return r>0?`${a.format(r)}:${h(i)}:${h(s)}`:`${a.format(i)}:${h(s)}`}var D=["position:absolute","inline-size:1px","block-size:1px","padding:0","margin:-1px","overflow:hidden","clip-path:inset(50%)","white-space:nowrap","border:0"].join(";"),E=new WeakMap;function P(n,t){let e=E.get(t);e||E.set(t,e=new Map);let r=e.get(n);if(!r||!r.region.isConnected){let s=(t.ownerDocument||document).createElement("span");s.setAttribute("data-vb-announcer",n),s.setAttribute("role",n==="assertive"?"alert":"status"),s.setAttribute("aria-live",n),s.setAttribute("aria-atomic","true"),s.style.cssText=D,t.appendChild(s),r={region:s},e.set(n,r)}return r}function T(n,{politeness:t="polite",root:e}={}){let r=String(n??"").trim();if(!r||typeof document>"u")return null;let i=e||document.body;if(!i)return null;let o=P(t==="assertive"?"assertive":"polite",i);return clearTimeout(o.write),clearTimeout(o.clear),o.region.textContent="",o.write=setTimeout(()=>{o.region.textContent=r,o.clear=setTimeout(()=>{o.region.textContent=""},7e3)},50),o.region}var m=[.5,.75,1,1.25,1.5,2],C=3e3,d=10,B=5,q='input, button, a[href], summary, select, textarea, video[controls], [contenteditable]:not([contenteditable="false"])',F={player:"Video player",controls:"Video controls","play-video":"Play video",play:"Play",pause:"Pause",seek:"Seek","skip-back":"Skip back 10 seconds","skip-forward":"Skip forward 10 seconds",mute:"Mute",volume:"Volume",speed:"Playback speed {rate}",captions:"Captions",fullscreen:"Fullscreen","exit-fullscreen":"Exit fullscreen",playing:"Playing",paused:"Paused",ended:"Ended",buffering:"Buffering","time-of":"{current} of {duration}"},b=class extends l{#t=null;#r=null;#e=!1;#o=null;#l=null;#u=null;#s=null;#I=null;#z=null;#f=null;#D=null;#P=null;#m=null;#d=null;#v=null;#U=null;#T=null;#n=null;#y=2;#B=null;#q=null;#g=null;#F=!1;#w="en";#C=null;setup(){if(this.#t=this.querySelector("video"),!this.#t)return!1;this.#r=this.querySelector(".track-list"),this.#t.removeAttribute("controls"),this.#W(),this.#Y(),this.#J(),this.#Z(),this.#tt(),this.#Q(),this.#G(),this.#R(),this.hasAttribute("muted")&&(this.#t.muted=!0),this.#h(),!this.#r&&this.hasAttribute("loop")&&(this.#t.loop=!0),this.#F||(this.#F=!0,globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches?this.#t.autoplay&&(this.#t.autoplay=!1,this.#t.pause()):this.hasAttribute("autoplay")&&this.#t.play().catch(()=>{})),this.#a(),this.#B=()=>{let e=this.shadowRoot?.querySelector(".player");e&&(e.style.display="none",e.offsetHeight,e.style.display="")},this.listen(window,"vb:theme-change",this.#B),this.#q=()=>{let e=this.#A();e!==this.hasAttribute("data-fullscreen")&&(this.#O(e),this.#v.setAttribute("aria-label",this.#i(e?"exit-fullscreen":"fullscreen")),this.#c("video-player:fullscreen",{active:e}))},this.listen(document,"fullscreenchange",this.#q),this.#O(this.#A());let t=this.#$();return t&&this.hasAttribute("captions")&&(t.mode="showing"),this.#K(),this.listen(this.#t.textTracks,"change",()=>this.#K()),this.#e=!this.#t.paused&&!this.#t.ended,this.#p(this.#t.ended?"ended":this.#e?"playing":this.#t.currentTime>0?"paused":"idle"),this.#l.setAttribute("aria-label",this.#i(this.#e?"pause":"play")),this.#L(),this.#x(),!0}teardown(){this.#t&&this.#t.setAttribute("controls",""),this.#n!=null&&clearTimeout(this.#n),this.#n=null}get src(){return this.#t?.getAttribute("src")||this.#t?.currentSrc||""}set src(t){if(!this.#t)return;let e=t==null?"":String(t);this.#t.getAttribute("src")!==e&&(this.#t.setAttribute("src",e),this.#t.load?.(),this.#c("video-player:src-changed",{src:e,source:"property"}))}get currentTime(){return this.#t?.currentTime??0}set currentTime(t){this.#t&&(this.#t.currentTime=Number(t)||0)}#W(){if(this.shadowRoot)return;let t=this.attachShadow({mode:"open"});t.innerHTML=`
      <style>${this.#N()}</style>
      <div part="player" class="player">
        <slot></slot>
        <button part="play-overlay" class="play-overlay" type="button" aria-label="Play video">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="48" height="48">
            <path d="M8 5v14l11-7z"/>
          </svg>
        </button>
        <div class="buffer-indicator" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10" opacity="0.3"/>
            <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
          </svg>
        </div>
        <div class="controls-gradient" aria-hidden="true"></div>
        <div part="controls" class="controls" role="group" aria-label="Video controls">
          <div class="timeline-wrap">
            <input part="timeline" type="range" class="timeline"
                   min="0" max="100" value="0" step="0.1"
                   aria-label="Seek" aria-valuetext="0:00 of 0:00">
            <div class="timeline-buffer"></div>
            <div class="timeline-fill"></div>
          </div>
          <div class="controls-row">
            <button part="play-button" class="play-btn" type="button" aria-label="Play">
              <svg class="icon-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
                <path d="M8 5v14l11-7z"/>
              </svg>
              <svg class="icon-pause" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
                <path d="M6 19h4V5H6zm8-14v14h4V5z"/>
              </svg>
            </button>
            <button class="skip-back-btn" type="button" aria-label="Skip back 10 seconds">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="18" height="18">
                <path d="M11.99 5V1l-5 5 5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6h-2c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/>
                <text x="12" y="15.5" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" font-family="system-ui">10</text>
              </svg>
            </button>
            <button class="skip-forward-btn" type="button" aria-label="Skip forward 10 seconds">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="18" height="18">
                <path d="M12.01 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z"/>
                <text x="12" y="15.5" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" font-family="system-ui">10</text>
              </svg>
            </button>
            <div class="volume-wrap">
              <button part="mute-button" class="mute-btn" type="button" aria-label="Mute" aria-pressed="false">
                <svg class="icon-vol" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="18" height="18">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
                </svg>
                <svg class="icon-muted" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="18" height="18">
                  <path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>
                </svg>
              </button>
              <input part="volume" type="range" class="volume"
                     min="0" max="1" value="1" step="0.05"
                     aria-label="Volume" aria-valuetext="100%">
            </div>
            <span part="time-display" class="time-display">
              <time class="current-time">0:00</time>
              <span class="time-sep"> / </span>
              <time class="duration">0:00</time>
            </span>
            <span class="spacer"></span>
            <button part="speed-button" class="speed-btn" type="button" aria-label="Playback speed 1x">
              <span>1x</span>
            </button>
            <button part="captions-button" class="captions-btn" type="button" aria-label="Captions" aria-pressed="false">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
                <path d="M19 4H5c-1.11 0-2 .9-2 2v12c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1c0 .55-.45 1-1 1H7c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1z"/>
              </svg>
            </button>
            <button part="fullscreen-button" class="fullscreen-btn" type="button" aria-label="Fullscreen">
              <svg class="icon-fs-enter" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
                <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>
              </svg>
              <svg class="icon-fs-exit" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
                <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="sr-status" role="status" aria-live="polite"></div>
      </div>
    `,this.#o=t.querySelector(".controls"),this.#l=t.querySelector(".play-btn"),this.#u=t.querySelector(".play-overlay"),this.#s=t.querySelector(".timeline"),this.#I=t.querySelector(".timeline-fill"),this.#z=t.querySelector(".timeline-buffer"),this.#f=t.querySelector(".volume"),this.#D=t.querySelector(".current-time"),this.#P=t.querySelector(".duration"),this.#m=t.querySelector(".speed-btn"),this.#d=t.querySelector(".captions-btn"),this.#v=t.querySelector(".fullscreen-btn"),this.#U=t.querySelector(".buffer-indicator"),this.#T=t.querySelector(".sr-status"),this.#g=t.querySelector(".mute-btn")}#R(){let t=this.#t.querySelector('track[kind="captions"], track[kind="subtitles"]');this.#d.hidden=!t}#i(t,e={}){let r=this.getAttribute(`data-label-${t}`)??F[t]??t;for(let[i,s]of Object.entries(e))r=r.replaceAll(`{${i}}`,s);return r}#Y(){this.#w=c(this);try{this.#C=u(this.#w,{useGrouping:!1})}catch{this.#C=u("en",{useGrouping:!1})}}#G(){let t=this.shadowRoot,e=(r,i)=>t.querySelector(r)?.setAttribute("aria-label",this.#i(i));e(".controls","controls"),e(".play-overlay","play-video"),e(".timeline","seek"),e(".skip-back-btn","skip-back"),e(".skip-forward-btn","skip-forward"),e(".mute-btn","mute"),e(".volume","volume"),e(".captions-btn","captions"),this.#v.setAttribute("aria-label",this.#i(this.#A()?"exit-fullscreen":"fullscreen")),this.#V(),this.hasAttribute("tabindex")||this.setAttribute("tabindex","0"),this.hasAttribute("role")||this.setAttribute("role","group"),!this.hasAttribute("aria-label")&&!this.hasAttribute("aria-labelledby")&&this.setAttribute("aria-label",this.#i("player")),this.hasAttribute("aria-keyshortcuts")||this.setAttribute("aria-keyshortcuts","Space k ArrowLeft ArrowRight ArrowUp ArrowDown m f c")}#V(){let t=m[this.#y],e=`${this.#C?.format(t)??t}x`,r=this.#m.querySelector("span");r.textContent=e,this.#m.setAttribute("aria-label",this.#i("speed",{rate:e}))}#N(){return`
      :host {
        display: block;
        --_accent: var(--video-player-accent, var(--color-primary, oklch(55% 0.2 260)));
        --_controls-text: var(--video-player-controls-text, #fff);
        --_radius: var(--video-player-radius, var(--radius-m, 0.5rem));
        --_border: var(--video-player-border, none);
        --_shadow: var(--video-player-shadow, none);
        --_controls-padding: var(--video-player-controls-padding, var(--size-xs, 0.5rem) var(--size-s, 0.75rem));
        --_overlay-bg: var(--video-player-overlay-bg, oklch(0% 0 0 / 0.4));
        --_timeline-height: var(--video-player-timeline-height, 4px);
        --_timeline-buffer: var(--video-player-timeline-buffer, oklch(100% 0 0 / 0.3));
      }

      .player {
        position: relative;
        container-type: normal;
        background: #000;
        border: var(--_border);
        border-radius: var(--_radius);
        box-shadow: var(--_shadow);
        overflow: hidden;
        line-height: 0;
      }

      /* \u2500\u2500 Slotted video \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      ::slotted(video) {
        display: block;
        width: 100%;
        height: auto;
        aspect-ratio: 16 / 9;  /* fallback before metadata loads; intrinsic ratio overrides once known */
      }

      ::slotted(details) {
        line-height: 1.5;
      }

      /* \u2500\u2500 Play overlay \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .play-overlay {
        all: unset;
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 2;
        transition: opacity var(--duration-fast, 200ms) var(--ease-default, ease);
      }

      .play-overlay svg {
        background: var(--_overlay-bg);
        border-radius: var(--radius-full, 50%);
        padding: 1rem;
        color: var(--_controls-text);
        transition: transform var(--duration-fast, 150ms) var(--ease-default, ease),
                    background var(--duration-fast, 150ms) var(--ease-default, ease);
      }

      .play-overlay:hover svg {
        transform: scale(1.1);
        background: oklch(0% 0 0 / 0.6);
      }

      .play-overlay:focus-visible svg {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 4px;
      }

      :host([state="playing"]) .play-overlay,
      :host([state="buffering"]) .play-overlay {
        opacity: 0;
        pointer-events: none;
      }

      :host([state="paused"]) .play-overlay {
        opacity: 0;
        pointer-events: none;
      }

      :host([state="ended"]) .play-overlay {
        opacity: 1;
        pointer-events: auto;
      }

      /* \u2500\u2500 Buffer indicator \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .buffer-indicator {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        z-index: 1;
        opacity: 0;
        color: var(--_controls-text);
        transition: opacity var(--duration-fast, 200ms) var(--ease-default, ease);
      }

      .buffer-indicator svg {
        animation: vp-spin 1s linear infinite;
      }

      :host([state="buffering"]) .buffer-indicator {
        opacity: 1;
      }

      @keyframes vp-spin {
        to { transform: rotate(360deg); }
      }

      /* \u2500\u2500 Controls gradient \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .controls-gradient {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        height: 120px;
        background: linear-gradient(transparent, oklch(0% 0 0 / 0.7));
        pointer-events: none;
        z-index: 3;
        transition: opacity var(--duration-fast, 300ms) var(--ease-default, ease);
      }

      /* \u2500\u2500 Controls overlay \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      /* Media transport controls stay left-to-right in RTL pages (the
         timeline runs start\u2192end of the media, like every platform player);
         the fill/buffer bars and the volume gradient rely on this. */
      .controls {
        direction: ltr;
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 4;
        padding: var(--_controls-padding);
        color: var(--_controls-text);
        line-height: 1.4;
        transition: opacity var(--duration-fast, 300ms) var(--ease-default, ease),
                    visibility var(--duration-fast, 300ms);
      }

      /* Controls hidden state */
      :host([state="playing"]:not([controls])) .controls,
      :host([state="playing"]:not([controls])) .controls-gradient {
        opacity: 0;
        visibility: hidden;
      }

      :host([state="playing"]:not([controls])) {
        cursor: none;
      }

      /* \u2500\u2500 Timeline \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .timeline-wrap {
        position: relative;
        height: 1.25rem;
        display: flex;
        align-items: center;
        margin-block-end: var(--size-3xs, 2px);
      }

      .timeline-fill {
        position: absolute;
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        height: var(--_timeline-height);
        background: var(--_accent);
        pointer-events: none;
        border-radius: var(--radius-full, 2px);
        width: 0%;
        z-index: 2;
        transition: width var(--duration-instant, 50ms) linear;
      }

      .timeline-buffer {
        position: absolute;
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        height: var(--_timeline-height);
        background: var(--_timeline-buffer);
        pointer-events: none;
        border-radius: var(--radius-full, 2px);
        width: 0%;
        z-index: 1;
      }

      .timeline {
        width: 100%;
        height: 1.25rem;
        appearance: none;
        background: transparent;
        cursor: pointer;
        position: relative;
        z-index: 3;
      }

      .timeline::-webkit-slider-runnable-track {
        height: var(--_timeline-height);
        background: oklch(100% 0 0 / 0.2);
        border-radius: var(--radius-full, 2px);
      }

      .timeline::-moz-range-track {
        height: var(--_timeline-height);
        background: oklch(100% 0 0 / 0.2);
        border-radius: var(--radius-full, 2px);
      }

      .timeline::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 14px;
        height: 14px;
        border-radius: var(--radius-full, 50%);
        background: var(--_accent);
        border: 2px solid var(--_controls-text);
        cursor: pointer;
        margin-top: -5px;
        transition: transform var(--duration-fast, 100ms) var(--ease-default, ease);
      }

      .timeline:hover::-webkit-slider-thumb {
        transform: scale(1.3);
      }

      .timeline::-moz-range-thumb {
        width: 14px;
        height: 14px;
        border-radius: var(--radius-full, 50%);
        background: var(--_accent);
        border: 2px solid var(--_controls-text);
        cursor: pointer;
      }

      .timeline:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 4px;
        border-radius: var(--radius-s, 2px);
      }

      /* \u2500\u2500 Controls row \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .controls-row {
        display: flex;
        align-items: center;
        gap: var(--size-2xs, 4px);
      }

      .spacer { flex: 1; }

      /* \u2500\u2500 Shared button reset \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .controls-row button {
        all: unset;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 2rem;
        height: 2rem;
        border-radius: var(--radius-s, 4px);
        cursor: pointer;
        color: var(--_controls-text);
        transition: background var(--duration-fast, 100ms) var(--ease-default, ease);
      }

      .controls-row button:hover {
        background: oklch(100% 0 0 / 0.15);
      }

      .controls-row button:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 2px;
      }

      /* \u2500\u2500 Play button (controls row) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .icon-pause { display: none; }
      :host([state="playing"]) .icon-play { display: none; }
      :host([state="playing"]) .icon-pause { display: block; }

      /* \u2500\u2500 Fullscreen icons \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .icon-fs-exit { display: none; }
      :host([data-fullscreen]) .icon-fs-enter { display: none; }
      :host([data-fullscreen]) .icon-fs-exit { display: block; }

      /* \u2500\u2500 Mute icons \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .icon-muted { display: none; }
      :host([muted]) .icon-vol { display: none; }
      :host([muted]) .icon-muted { display: block; }

      /* \u2500\u2500 Volume \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .volume-wrap {
        display: flex;
        align-items: center;
        gap: 0;
        flex: 0 0 auto;
      }

      .volume {
        width: 60px;
        height: 1rem;
        appearance: none;
        background: transparent;
        cursor: pointer;
      }

      .volume::-webkit-slider-runnable-track {
        height: 3px;
        background: linear-gradient(to right,
          var(--_accent) calc(var(--_vol, 1) * 100%),
          oklch(100% 0 0 / 0.3) calc(var(--_vol, 1) * 100%));
        border-radius: var(--radius-full, 2px);
      }

      .volume::-moz-range-track {
        height: 3px;
        background: oklch(100% 0 0 / 0.3);
        border-radius: var(--radius-full, 2px);
      }

      .volume::-moz-range-progress {
        height: 3px;
        background: var(--_accent);
        border-radius: var(--radius-full, 2px);
      }

      .volume::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 10px;
        height: 10px;
        border-radius: var(--radius-full, 50%);
        background: var(--_controls-text);
        border: none;
        cursor: pointer;
        margin-top: -3.5px;
        transition: transform var(--duration-fast, 100ms) var(--ease-default, ease);
      }

      .volume:hover::-webkit-slider-thumb {
        transform: scale(1.3);
      }

      .volume::-moz-range-thumb {
        width: 10px;
        height: 10px;
        border-radius: var(--radius-full, 50%);
        background: var(--_controls-text);
        border: none;
        cursor: pointer;
      }

      .volume:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 2px;
        border-radius: var(--radius-s, 2px);
      }

      /* \u2500\u2500 Time display \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .time-display {
        font-size: var(--font-size-xs, 0.75rem);
        font-family: var(--font-mono, ui-monospace, monospace);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        padding-inline: var(--size-2xs, 4px);
      }

      .time-sep { opacity: 0.6; }

      /* \u2500\u2500 Speed button \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .speed-btn {
        font-size: var(--font-size-xs, 0.75rem);
        font-weight: 600;
        min-width: 2.5rem;
        width: auto !important;
      }

      /* \u2500\u2500 Captions button \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      :host([captions]) .captions-btn {
        background: oklch(100% 0 0 / 0.2);
      }

      .captions-btn[hidden] { display: none; }

      /* \u2500\u2500 Screen reader only \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .sr-status {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      /* \u2500\u2500 Forced colors \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      /* Background-only bars vanish under forced colors (backgrounds become
         Canvas). Paint progress with system colours and outline the tracks. */
      @media (forced-colors: active) {
        .timeline-fill {
          forced-color-adjust: none;
          background: Highlight;
        }

        .timeline-buffer {
          forced-color-adjust: none;
          background: GrayText;
        }

        .timeline::-webkit-slider-runnable-track {
          border: 1px solid CanvasText;
        }

        .timeline::-moz-range-track {
          border: 1px solid CanvasText;
        }

        .volume {
          forced-color-adjust: none;
        }

        .volume::-webkit-slider-runnable-track {
          border: 1px solid CanvasText;
          background: linear-gradient(to right,
            Highlight calc(var(--_vol, 1) * 100%),
            Canvas calc(var(--_vol, 1) * 100%));
        }

        .volume::-moz-range-track {
          border: 1px solid CanvasText;
          background: Canvas;
        }

        .volume::-moz-range-progress {
          background: Highlight;
        }

        .volume::-webkit-slider-thumb {
          background: CanvasText;
        }

        .volume::-moz-range-thumb {
          background: CanvasText;
        }

        .play-overlay svg {
          border: 1px solid CanvasText;
        }
      }

      /* \u2500\u2500 Reduced motion \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      @media (prefers-reduced-motion: reduce) {
        .play-overlay svg,
        .buffer-indicator svg,
        .controls,
        .controls-gradient,
        .timeline-fill,
        .timeline::-webkit-slider-thumb,
        .volume::-webkit-slider-thumb,
        .controls-row button {
          transition: none;
        }

        .buffer-indicator svg {
          animation: none;
        }

        .play-overlay:hover svg,
        .timeline:hover::-webkit-slider-thumb,
        .volume:hover::-webkit-slider-thumb {
          transform: none;
        }

        /* Keep controls permanently visible */
        :host([state="playing"]:not([controls])) .controls,
        :host([state="playing"]:not([controls])) .controls-gradient {
          opacity: 1;
          visibility: visible;
        }

        :host([state="playing"]:not([controls])) {
          cursor: auto;
        }
      }
    `}#J(){let t=this.#t;this.listen(t,"timeupdate",()=>this.#x()),this.listen(t,"loadedmetadata",()=>{this.#L(),this.#x()}),this.listen(t,"durationchange",()=>this.#L()),this.listen(t,"progress",()=>this.#it()),this.listen(t,"volumechange",()=>this.#h()),this.listen(t,"play",()=>{this.#e=!0,this.#p("playing"),this.#l.setAttribute("aria-label",this.#i("pause")),this.#E(this.#i("playing")),this.#c("video-player:play",{currentTime:t.currentTime,src:t.currentSrc})}),this.listen(t,"pause",()=>{this.#e=!1,t.ended||this.#p("paused"),this.#l.setAttribute("aria-label",this.#i("play")),this.#a(),this.#E(this.#i("paused")),this.#c("video-player:pause",{currentTime:t.currentTime})}),this.listen(t,"ended",()=>{this.#e=!1,this.#p("ended"),this.#l.setAttribute("aria-label",this.#i("play")),this.#a();let e=this.#r?.querySelector("li[data-video-active]");e&&e.setAttribute("data-video-played",""),this.#r&&this.#rt(),this.#E(this.#i("ended")),this.#c("video-player:ended",{src:t.currentSrc})}),this.listen(t,"waiting",()=>{this.#e&&(this.#p("buffering"),this.#E(this.#i("buffering")))}),this.listen(t,"playing",()=>{this.getAttribute("state")==="buffering"&&this.#p("playing")})}#p(t){this.setAttribute("state",t),this.#u&&(this.#u.inert=!(t==="idle"||t==="ended"))}#Z(){let t=this.shadowRoot,e=()=>{this.#e?this.#t.pause():this.#t.play().catch(()=>{})};this.listen(this.#u,"click",i=>{i.stopPropagation(),this.#t.play().catch(()=>{})});let r=t.querySelector(".player");this.listen(r,"click",i=>{let s=i.target;s.closest(".controls")||s.closest(".play-overlay")||s!==this.#t&&s!==r||e()}),this.listen(this.#l,"click",e),this.listen(this.#s,"input",()=>{this.#t.duration&&(this.#t.currentTime=Number(this.#s.value)/100*this.#t.duration,this.#_())}),this.listen(this.#s,"keydown",i=>{let s=i;if(s.altKey||s.ctrlKey||s.metaKey)return;let o={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[s.key];o&&(s.preventDefault(),this.#b(o*B))}),this.listen(t.querySelector(".skip-back-btn"),"click",()=>this.#b(-d)),this.listen(t.querySelector(".skip-forward-btn"),"click",()=>this.#b(d)),this.listen(this.#f,"input",()=>{this.#t.volume=Number(this.#f.value),this.#t.muted=!1,this.#h()}),this.listen(this.#g,"click",()=>{this.#t.muted=!this.#t.muted,this.#h()}),this.listen(this.#m,"click",()=>{this.#y=(this.#y+1)%m.length;let i=m[this.#y];this.#t.playbackRate=i,this.#V(),T(this.#m.getAttribute("aria-label")||""),this.#c("video-player:speed",{rate:i})}),this.listen(this.#d,"click",()=>{let i=this.#$();if(!i)return;let s=i.mode==="showing";i.mode=s?"hidden":"showing";let o=!s;this.toggleAttribute("captions",o),this.#d.setAttribute("aria-pressed",String(o)),this.#c("video-player:captions",{active:o,label:i.label})}),this.listen(this.#v,"click",()=>this.#j()),this.listen(this,"keydown",i=>this.#st(i))}#X(t){for(let e of t.composedPath()){if(e===this)return!1;if(e instanceof Element&&e.matches(q))return!0}return!1}#b(t){let e=this.#t.duration||0;this.#t.currentTime=Math.min(e,Math.max(0,this.#t.currentTime+t)),this.#a(),this.#x()}#Q(){let t=this.shadowRoot?.querySelector(".player"),e=()=>{this.#a(),this.#M(C)};this.listen(t,"mousemove",e),this.listen(t,"mouseenter",e),this.listen(t,"mouseleave",()=>this.#M(500)),this.listen(t,"touchstart",()=>{this.hasAttribute("controls")?this.#H():e()},{passive:!0}),this.listen(this.#o,"mouseenter",()=>{this.#n!=null&&clearTimeout(this.#n),this.#a()}),this.listen(this.#o,"focusin",()=>{this.#n!=null&&clearTimeout(this.#n),this.#a()}),this.listen(this.#o,"focusout",()=>this.#M(C))}#M(t){this.#n!=null&&clearTimeout(this.#n),this.#n=null,this.#e&&(this.#n=setTimeout(()=>this.#H(),t))}#a(){this.setAttribute("controls","")}#H(){let t=this.shadowRoot?.activeElement;t&&this.#o?.contains(t)||this.removeAttribute("controls")}#tt(){this.#r&&this.listen(this.#r,"click",t=>{let e=t.target.closest("a[href]");e&&(t.preventDefault(),this.#k(e.href,e.closest("li"),e))})}#k(t,e,r){this.#r.querySelectorAll("li").forEach(a=>a.removeAttribute("data-video-active")),e&&e.setAttribute("data-video-active",""),this.#t.src=t;let s=r?.getAttribute("data-poster");s&&(this.#t.poster=s);let o=r?.getAttribute("data-captions");this.#et(o),this.#t.play().catch(()=>{}),this.#c("video-player:track-change",{src:t,title:r?.textContent??""})}#et(t){if(this.#t.querySelectorAll("track[data-dynamic]").forEach(r=>r.remove()),t){let r=document.createElement("track");r.kind="captions",r.src=t,r.default=!0,r.setAttribute("data-dynamic",""),this.#t.appendChild(r),this.hasAttribute("captions")&&(r.track.mode="showing")}this.#R()}#rt(){if(!this.#r)return;let t=[...this.#r.querySelectorAll("li")],e=t.findIndex(i=>i.hasAttribute("data-video-active"));if(this.hasAttribute("shuffle")){let i=t.filter((s,o)=>o!==e);if(i.length){let s=i[Math.floor(Math.random()*i.length)],o=s.querySelector("a[href]");o&&this.#k(o.href,s,o)}return}let r=e+1;if(r<t.length){let i=t[r].querySelector("a[href]");i&&this.#k(i.href,t[r],i)}else if(this.hasAttribute("loop")){let i=t[0]?.querySelector("a[href]");i&&this.#k(i.href,t[0],i)}}#x(){let t=this.#t.currentTime,e=this.#t.duration||0,r=e?t/e*100:0;this.#D.textContent=this.#S(t),this.#s.value=String(r),this.#_(),this.#I.style.width=`${r}%`}#_(){this.#s.setAttribute("aria-valuetext",this.#i("time-of",{current:this.#S(this.#t.currentTime),duration:this.#S(this.#t.duration||0)}))}#L(){let t=this.#t.duration||0;this.#P.textContent=this.#S(t),this.#_()}#it(){let t=this.#t.buffered,e=this.#t.duration||0;if(t.length>0&&e){let r=t.end(t.length-1);this.#z.style.width=`${r/e*100}%`}}#A(){let t=document.fullscreenElement;return!!t&&(t===this||t===this.#t)}#O(t){t?this.setAttribute("data-fullscreen",""):this.removeAttribute("data-fullscreen")}#j(){this.#A()?document.exitFullscreen().catch(()=>{}):this.requestFullscreen().catch(()=>{this.#t.requestFullscreen?.().catch(()=>{})})}#K(){let t=this.#$();if(!t||!this.#d)return;let e=t.mode==="showing";this.toggleAttribute("captions",e),this.#d.setAttribute("aria-pressed",String(e))}#$(){let t=this.#t.textTracks;for(let e=0;e<t.length;e++)if(t[e].kind==="captions"||t[e].kind==="subtitles")return t[e];return null}#st(t){if(!(t.defaultPrevented||t.altKey||t.ctrlKey||t.metaKey)&&!this.#X(t))switch(t.key){case" ":case"k":case"K":t.preventDefault(),this.#e?this.#t.pause():this.#t.play().catch(()=>{});break;case"ArrowLeft":t.preventDefault(),this.#b(-d);break;case"ArrowRight":t.preventDefault(),this.#b(d);break;case"ArrowUp":t.preventDefault(),this.#t.volume=Math.min(1,this.#t.volume+.05),this.#h(),this.#a();break;case"ArrowDown":t.preventDefault(),this.#t.volume=Math.max(0,this.#t.volume-.05),this.#h(),this.#a();break;case"m":case"M":this.#t.muted=!this.#t.muted,this.#h();break;case"f":case"F":this.#j();break;case"c":case"C":this.#d.click();break}}#h(){if(!this.#t||!this.#g)return;let t=this.#t.muted;this.toggleAttribute("muted",t),this.#g.setAttribute("aria-pressed",String(t));let e=this.#t.volume;this.#f.value=String(e),this.#f.style.setProperty("--_vol",t?"0":String(e));let r;try{r=new Intl.NumberFormat(this.#w,{style:"percent"}).format(e)}catch{r=`${Math.round(e*100)}%`}this.#f.setAttribute("aria-valuetext",r)}#S(t){return S(t,this.#w)}#E(t){this.#T&&(this.#T.textContent=t)}#c(t,e){this.dispatchEvent(new CustomEvent(t,{bubbles:!0,composed:!0,detail:e}))}};k("video-player",b);export{b as VideoPlayerElement};
//# sourceMappingURL=video-player.js.map
