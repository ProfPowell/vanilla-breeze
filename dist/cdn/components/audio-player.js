var H=typeof window<"u"&&typeof window.matchMedia=="function"?window.matchMedia("(prefers-reduced-motion: reduce)"):{matches:!1};var y=new Map;function g(n,t,e={}){let r=e.priority??10,i={impl:t,bundle:e.bundle,contract:e.contract,priority:r},s=y.get(n);if(customElements.get(n)){if(!s||s.priority>=r){s&&s.priority===r&&s.impl!==t&&console.warn(`[VB Bundle] Tag <${n}> already registered by "${s.bundle}" (priority ${s.priority}). Skipping "${e.bundle}".`);return}console.warn(`[VB Bundle] Tag <${n}> defined by "${s.bundle}" cannot be replaced (customElements.define is permanent). "${e.bundle}" has higher priority but arrived late.`);return}if(s&&s.priority>=r){s.priority===r&&console.warn(`[VB Bundle] Tag <${n}> already registered by "${s.bundle}". Skipping "${e.bundle}" (first wins at equal priority).`);return}y.set(n,i),customElements.define(n,t)}function C(n,t){for(let e=n;e&&e!==HTMLElement.prototype;e=Object.getPrototypeOf(e)){let r=Object.getOwnPropertyDescriptor(e,t);if(r)return r.get||r.set?r:null}return null}var l=class extends HTMLElement{#t=[];#e=new Set;#r;#a=null;constructor(){super(),this.hasAttribute("data-upgraded")&&this.removeAttribute("data-upgraded"),this.#s()}#s(){let t=Object.keys(this);if(t.length===0)return;let e=this,r=Object.getPrototypeOf(this);for(let i of t){let s=C(r,i);if(!s)continue;let o=e[i];delete e[i],s.set&&(this.#a??=new Map).set(i,o)}}#n(){let t=this.#a;if(!t)return;this.#a=null;let e=this;for(let[r,i]of t)try{e[r]=i}catch(s){console.warn(`[${this.localName}] "${r}" was set before the element was defined and could not be applied.`,s)}}connectedCallback(){if(!this.hasAttribute("data-upgraded")){if(this.setup()===!1){this._clearListeners();return}this.setAttribute("data-upgraded",""),this.#n(),queueMicrotask(()=>{this.isConnected&&this.dispatchEvent(new CustomEvent(`${this.localName}:upgraded`,{bubbles:!0}))})}}disconnectedCallback(){this._clearListeners(),this.removeAttribute("data-upgraded"),this.teardown()}_clearListeners(){for(let t of this.#t)t();if(this.#t=[],this.#e.size>0){for(let t of this.#e)typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(t);this.#e.clear()}}listen(t,e,r,i){t.addEventListener(e,r,i),this.#t.push(()=>t.removeEventListener(e,r,i))}raf(t){let e=0,r=!1;return e=requestAnimationFrame(i=>{r=!0,this.#e.delete(e),this.isConnected&&t(i)}),r||this.#e.add(e),e}cancelRaf(t){t!=null&&this.#e.delete(t)&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(t)}_reinit(){if(this._clearListeners(),this.teardown(),this.removeAttribute("data-upgraded"),!!this.isConnected){if(this.setup()===!1){this._clearListeners();return}this.setAttribute("data-upgraded",""),this.#n()}}setup(){}teardown(){}setState(t,e){if(!this.#r){if(typeof this.attachInternals!="function")return;try{this.#r=this.attachInternals()}catch{return}}let r=this.#r?.states;if(r)try{e?r.add(t):r.delete(t)}catch{try{let i=`--${t}`;e?r.add(i):r.delete(i)}catch{}}}_adoptInternals(t){this.#r||(this.#r=t)}#i(){return this.constructor.formAssociated&&this.#r?this.#r:null}get validity(){return this.#i()?.validity}get validationMessage(){return this.#i()?.validationMessage??""}get willValidate(){return this.#i()?.willValidate??!1}get form(){return this.#i()?.form??null}checkValidity(){return this.#i()?.checkValidity()??!0}reportValidity(){return this.#i()?.reportValidity()??!0}};function c(n){return[...n.querySelectorAll("li")].filter(t=>t.querySelector("a[href]"))}function w(n){return n.querySelector("li[data-audio-active]")}function x(n,t,e){let r=e.querySelector("a[href]");return r?(t.querySelectorAll("li[data-audio-active]").forEach(i=>{i!==e&&i.removeAttribute("data-audio-active")}),e.setAttribute("data-audio-active",""),n.src=r.href,n.play()?.catch(()=>{}),{src:r.href,title:r.textContent?.trim()??""}):null}function A(n){let t=w(n);return t?.setAttribute("data-audio-played",""),t}function S(n,{loop:t=!1}={}){let e=c(n);if(!e.length)return null;let r=w(n),i=r?e.indexOf(r):-1;return i+1<e.length?e[i+1]:t?e[0]:null}function u(n){return f(n&&n.closest("[lang]")?.lang||(typeof document<"u"?document.documentElement?.lang:"")||(typeof navigator<"u"?navigator.language:"")||"en")}function f(n,t="en-US"){try{if(n)return Intl.getCanonicalLocales(n),n}catch{}try{return Intl.getCanonicalLocales(t),t}catch{return"en-US"}}var _=64;function k(n,t,e){let r=n.get(t);if(r!==void 0)return r;let i=e();if(n.size>=_){let s=n.keys().next().value;s!==void 0&&n.delete(s)}return n.set(t,i),i}function E(n,t){if(!t)return n;let e=t,r=Object.keys(e).filter(i=>e[i]!==void 0).sort();return r.length?`${n}|${r.map(i=>`${i}=${String(e[i])}`).join("&")}`:n}var $=new Map;var D=new Map;function I(n,t){let e=f(n??u());return k($,E(e,t),()=>new Intl.NumberFormat(e,t))}function T(n,t){let e=Number.isFinite(n)&&n>0?Math.floor(n):0,r=Math.floor(e/3600),i=Math.floor(e%3600/60),s=e%60,o=f(t??u()),a=I(o,{useGrouping:!1}),m=Intl.DurationFormat;if(m)try{let L=k(D,E(o,{style:"digital",hoursDisplay:"auto"}),()=>new m(o,{style:"digital",hoursDisplay:"auto"})).formatToParts({hours:r,minutes:i,seconds:s}),v=!0;return L.map(h=>v&&h.type==="integer"?(v=!1,a.format(h.unit==="hour"?r:i)):h.value).join("")}catch{}let M=a.format(0),d=b=>a.format(b).padStart(2,M);return r>0?`${a.format(r)}:${d(i)}:${d(s)}`:`${a.format(i)}:${d(s)}`}var P='input:not([type="range"]), select, textarea, audio, [contenteditable]:not([contenteditable="false"])',z='button, summary, [role="button"]',q='input[type="range"], [role="slider"]',p=class extends l{static get observedAttributes(){return["loop","shuffle"]}#t=null;#e=null;#r=!1;#a=null;#s=null;#n=null;#i=null;#l=null;#x=null;#A=null;#o=null;#h=null;#c=null;#f=!1;#u=new Set;#S=null;#v=!1;setup(){if(this.#t=this.querySelector("audio"),!this.#t)return!1;this.#e=this.querySelector(".track-list"),this.#t.removeAttribute("controls");let t=!this.shadowRoot;this.#M(),t&&(this.#C(),this.#$(),this.#I()),this.#w(),this.#k(),this.#d();let e=this.#t;return(e.error||e.networkState===HTMLMediaElement.NETWORK_NO_SOURCE&&(e.hasAttribute("src")||e.querySelector("source")))&&this.#E(),e.readyState>=HTMLMediaElement.HAVE_METADATA&&(this.#g(),this.#p()),this.hasAttribute("autoplay")&&this.#t.play().catch(()=>{}),this.#S=()=>{let r=this.shadowRoot?.querySelector(".player");r&&(r.style.display="none",r.offsetHeight,r.style.display="")},this.listen(window,"vb:theme-change",this.#S),!0}teardown(){this.#t&&this.#t.setAttribute("controls","")}attributeChangedCallback(t){t==="loop"?this.#k():t==="shuffle"&&this.#u.clear()}#k(){this.#t&&(this.hasAttribute("loop")&&!this.#e?(this.#t.loop=!0,this.#v=!0):this.#v&&(this.#t.loop=!1,this.#v=!1))}get src(){return this.#t?.getAttribute("src")||this.#t?.currentSrc||""}set src(t){if(!this.#t)return;let e=t==null?"":String(t);this.#t.getAttribute("src")!==e&&(this.#t.setAttribute("src",e),this.#t.load?.(),this.#P(),this.#w(),this.dispatchEvent(new CustomEvent("audio-player:src-changed",{detail:{src:e,source:"property"},bubbles:!0})))}get currentTime(){return this.#t?.currentTime??0}set currentTime(t){this.#t&&(this.#t.currentTime=Number(t)||0)}#M(){if(this.shadowRoot)return;let t=this.attachShadow({mode:"open"});t.innerHTML=`
      <style>${this.#L()}</style>
      <div part="player" class="player">
        <div part="controls" class="controls">
          <button part="play-button" class="play-btn" type="button" aria-label="Play">
            <svg class="icon-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
              <path d="M8 5v14l11-7z"/>
            </svg>
            <svg class="icon-pause" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20">
              <path d="M6 19h4V5H6zm8-14v14h4V5z"/>
            </svg>
          </button>
          <div class="timeline-group">
            <div part="track-info" class="track-info">
              <span class="track-title"></span>
              <span class="time-display">
                <time class="current-time">0:00</time>
                <span class="time-sep"> / </span>
                <time class="duration">0:00</time>
              </span>
            </div>
            <div class="timeline-wrap">
              <input part="timeline" type="range" class="timeline"
                     min="0" max="100" value="0" step="0.1"
                     aria-label="Seek" aria-valuetext="0:00 of 0:00">
              <div class="timeline-fill"></div>
            </div>
          </div>
          <div class="volume-wrap">
            <button class="mute-btn" type="button" aria-label="Mute" aria-pressed="false">
              <svg class="icon-vol" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="16" height="16">
                <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
              </svg>
              <svg class="icon-muted" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="16" height="16">
                <path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>
              </svg>
            </button>
            <input part="volume" type="range" class="volume"
                   min="0" max="1" value="1" step="0.01"
                   aria-label="Volume">
          </div>
        </div>
        <p part="error" class="error" role="status" hidden></p>
        <slot></slot>
      </div>
    `,this.#a=t.querySelector(".controls"),this.#s=t.querySelector(".play-btn"),this.#n=t.querySelector(".timeline"),this.#i=t.querySelector(".timeline-fill"),this.#l=t.querySelector(".volume"),this.#x=t.querySelector(".current-time"),this.#A=t.querySelector(".duration"),this.#o=t.querySelector(".track-title"),this.#h=t.querySelector(".mute-btn"),this.#c=t.querySelector(".error")}#L(){return`
      :host {
        display: block;
        --_accent: var(--audio-player-accent, var(--color-primary, oklch(55% 0.2 260)));
        --_bg: var(--audio-player-bg, var(--color-surface, #fff));
        --_radius: var(--audio-player-radius, var(--radius-m, 0.5rem));
        --_text: var(--audio-player-text, var(--color-text, inherit));
        --_border: var(--audio-player-border, var(--color-border, #ddd));
        --_shadow: var(--audio-player-shadow, none);
        --_padding: var(--audio-player-padding, var(--size-xs, 0.5rem) var(--size-s, 0.75rem));
      }

      .player {
        background: var(--_bg);
        color: var(--_text);
        border: var(--border-width-thin, 1px) solid var(--_border);
        border-radius: var(--_radius);
        box-shadow: var(--_shadow);
        overflow: hidden;
      }

      .controls {
        display: flex;
        align-items: center;
        gap: var(--size-xs, 0.5rem);
        padding: var(--_padding);
      }

      /* \u2500\u2500 Play button \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .play-btn {
        all: unset;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 2.25rem;
        height: 2.25rem;
        border-radius: var(--radius-full, 50%);
        background: var(--_accent);
        color: var(--color-text-on-primary, white);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color var(--duration-fast, 100ms) var(--ease-default, ease),
                    transform var(--duration-fast, 100ms) var(--ease-default, ease);
      }

      .play-btn:hover {
        background-color: var(--color-primary-hover, var(--_accent));
        transform: scale(1.05);
      }

      .play-btn:active {
        transform: scale(0.97);
      }

      .play-btn:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 2px;
      }

      .icon-pause { display: none; }
      :host([state="playing"]) .icon-play { display: none; }
      :host([state="playing"]) .icon-pause { display: block; }

      /* \u2500\u2500 Timeline group \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .timeline-group {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: var(--size-3xs, 2px);
      }

      .track-info {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--size-xs, 0.5rem);
        font-size: var(--font-size-xs, 0.75rem);
        line-height: 1.2;
      }

      .track-title {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        flex: 1;
        font-weight: 500;
      }

      .time-display {
        flex-shrink: 0;
        font-family: var(--font-mono, ui-monospace, monospace);
        font-variant-numeric: tabular-nums;
        color: var(--color-text-muted, #666);
      }

      .time-sep { opacity: 0.5; }

      .timeline-wrap {
        position: relative;
        height: 1.25rem;
        display: flex;
        align-items: center;
      }

      .timeline-fill {
        position: absolute;
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        height: 4px;
        background: var(--_accent);
        pointer-events: none;
        border-radius: var(--radius-full, 2px);
        width: 0%;
        transition: width var(--duration-instant, 50ms) linear;
      }

      .timeline {
        width: 100%;
        height: 1.25rem;
        appearance: none;
        background: transparent;
        cursor: pointer;
        position: relative;
        z-index: 1;
      }

      .timeline::-webkit-slider-runnable-track {
        height: 4px;
        background: var(--_border);
        border-radius: var(--radius-full, 2px);
      }

      .timeline::-moz-range-track {
        height: 4px;
        background: var(--_border);
        border-radius: var(--radius-full, 2px);
      }

      .timeline::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 12px;
        height: 12px;
        border-radius: var(--radius-full, 50%);
        background: var(--_accent);
        border: var(--border-width-medium, 2px) solid var(--_bg);
        box-shadow: var(--shadow-s, 0 1px 3px oklch(0% 0 0 / 0.2));
        cursor: pointer;
        margin-top: -4px;
        transition: transform var(--duration-fast, 100ms) var(--ease-default, ease);
      }

      .timeline:hover::-webkit-slider-thumb {
        transform: scale(1.2);
      }

      .timeline::-moz-range-thumb {
        width: 12px;
        height: 12px;
        border-radius: var(--radius-full, 50%);
        background: var(--_accent);
        border: var(--border-width-medium, 2px) solid var(--_bg);
        box-shadow: var(--shadow-s, 0 1px 3px oklch(0% 0 0 / 0.2));
        cursor: pointer;
      }

      .timeline::-moz-range-progress {
        height: 4px;
        background: var(--_accent);
        border-radius: var(--radius-full, 2px);
      }

      .timeline:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 4px;
        border-radius: var(--radius-s, 2px);
      }

      /* \u2500\u2500 Volume \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .volume-wrap {
        display: flex;
        align-items: center;
        gap: var(--size-2xs, 4px);
        flex: 0 0 80px;
        min-width: 0;
      }

      .mute-btn {
        all: unset;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: var(--color-text-muted, #666);
        flex-shrink: 0;
        transition: color var(--duration-fast, 100ms) var(--ease-default, ease);
      }

      .mute-btn:hover {
        color: var(--color-text, inherit);
      }

      .mute-btn:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 2px;
        border-radius: var(--radius-s, 2px);
      }

      .icon-muted { display: none; }
      :host([muted]) .icon-vol { display: none; }
      :host([muted]) .icon-muted { display: block; }

      .volume {
        flex: 1;
        min-width: 0;
        height: 1rem;
        appearance: none;
        background: transparent;
        cursor: pointer;
      }

      .volume::-webkit-slider-runnable-track {
        height: 3px;
        background: linear-gradient(to right,
          var(--_accent) calc(var(--_vol, 1) * 100%),
          var(--_border) calc(var(--_vol, 1) * 100%));
        border-radius: var(--radius-full, 2px);
      }

      .volume::-moz-range-track {
        height: 3px;
        background: var(--_border);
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
        background: var(--_accent);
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
        background: var(--_accent);
        border: none;
        cursor: pointer;
      }

      .volume:focus-visible {
        outline: var(--focus-ring-width, 2px) solid var(--color-focus-ring, var(--_accent));
        outline-offset: 2px;
        border-radius: var(--radius-s, 2px);
      }

      /* \u2500\u2500 Load error message \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      .error {
        margin: 0;
        padding: var(--size-2xs, 4px) var(--size-s, 0.75rem) var(--size-xs, 0.5rem);
        font-size: var(--font-size-xs, 0.75rem);
        color: var(--color-error-text, var(--color-error, #b00020));
      }
      .error[hidden] { display: none; }

      /* \u2500\u2500 Slot: hide native audio controls \u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      ::slotted(audio) {
        display: none !important;
      }

      /* \u2500\u2500 Reduced motion \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
      @media (prefers-reduced-motion: reduce) {
        .play-btn,
        .timeline-fill,
        .timeline::-webkit-slider-thumb,
        .volume::-webkit-slider-thumb,
        .mute-btn {
          transition: none;
        }
        .play-btn:hover,
        .play-btn:active,
        .timeline:hover::-webkit-slider-thumb,
        .volume:hover::-webkit-slider-thumb {
          transform: none;
        }
      }
    `}#C(){this.#t.addEventListener("timeupdate",()=>this.#p()),this.#t.addEventListener("loadedmetadata",()=>{this.#_(),this.#g(),this.#p()}),this.#t.addEventListener("emptied",()=>{this.#g(),this.#p()}),this.#t.addEventListener("volumechange",()=>this.#d()),this.#t.addEventListener("error",t=>{let e=t.target;if(e!==this.#t){if(e.localName!=="source"||this.#t.hasAttribute("src"))return;let r=e.nextElementSibling;for(;r&&r.localName!=="source";)r=r.nextElementSibling;if(r)return}this.#E()},!0),this.#t.addEventListener("play",()=>{this.#r=!0,this.setAttribute("state","playing"),this.#s.setAttribute("aria-label","Pause"),this.#b("audio-player:play",{currentTime:this.#t.currentTime,src:this.#t.currentSrc})}),this.#t.addEventListener("pause",()=>{this.#r=!1,this.setAttribute("state","paused"),this.#s.setAttribute("aria-label","Play"),this.#b("audio-player:pause",{currentTime:this.#t.currentTime})}),this.#t.addEventListener("ended",()=>{this.#r=!1,this.setAttribute("state","ended"),this.#s.setAttribute("aria-label","Play"),this.#e&&(A(this.#e),this.#z()),this.#b("audio-player:ended",{src:this.#t.currentSrc})})}#E(){this.setAttribute("data-state","error"),this.#c.textContent=`Audio could not be loaded${this.#o.textContent?`: ${this.#o.textContent}`:""}.`,this.#c.hidden=!1}#_(){this.getAttribute("data-state")==="error"&&this.removeAttribute("data-state"),this.#c.hidden=!0,this.#c.textContent=""}#d(){if(!this.#t||!this.#h)return;let t=this.#t.muted;t?this.setAttribute("muted",""):this.removeAttribute("muted"),this.#h.setAttribute("aria-pressed",String(t)),this.#l.style.setProperty("--_vol",t?"0":this.#l.value)}#$(){this.#s.addEventListener("click",()=>{this.#r?this.#t.pause():this.#t.play().catch(()=>{})}),this.#n.addEventListener("input",()=>{let e=Number(this.#n.value);this.#i.style.width=`${e}%`,this.#t.duration&&(this.#t.currentTime=e/100*this.#t.duration,this.#T(this.#t.currentTime,this.#t.duration))}),this.#n.addEventListener("pointerdown",()=>{this.#f=!0,this.setState("scrub-active",!0)});let t=()=>{this.#f&&(this.#f=!1,this.setState("scrub-active",!1))};this.#n.addEventListener("pointerup",t),this.#n.addEventListener("pointercancel",t),this.#n.addEventListener("change",t),this.#l.addEventListener("input",()=>{this.#t.volume=Number(this.#l.value),this.#t.muted=!1,this.#d()}),this.#h.addEventListener("click",()=>{this.#t.muted=!this.#t.muted,this.#d()}),this.addEventListener("keydown",e=>{if(!(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)&&!this.#D(e))switch(e.key){case" ":e.preventDefault(),this.#r?this.#t.pause():this.#t.play().catch(()=>{});break;case"ArrowLeft":e.preventDefault(),this.#t.currentTime=Math.max(0,this.#t.currentTime-10);break;case"ArrowRight":e.preventDefault(),this.#t.currentTime=Math.min(this.#t.duration||0,this.#t.currentTime+10);break;case"m":case"M":this.#t.muted=!this.#t.muted,this.#d();break}}),this.hasAttribute("role")||this.setAttribute("role","group"),!this.hasAttribute("aria-label")&&!this.hasAttribute("aria-labelledby")&&this.setAttribute("aria-label","Audio player"),this.hasAttribute("aria-keyshortcuts")||this.setAttribute("aria-keyshortcuts","Space ArrowLeft ArrowRight M")}#D(t){let e=t.key==="ArrowLeft"||t.key==="ArrowRight";for(let r of t.composedPath()){if(r===this)return!1;if(r instanceof Element&&(r.matches(P)||t.key===" "&&r.matches(z)||e&&r.matches(q)))return!0}return!1}#I(){this.#e&&this.#e.addEventListener("click",t=>{let r=t.target?.closest("a[href]"),i=r?.closest("li");!r||!i||(t.preventDefault(),this.#y(i))})}#y(t){if(!this.#e)return;let e=x(this.#t,this.#e,t);e&&(this.#u.add(t),this.#w(),this.#b("audio-player:track-change",e))}#P(){if(!this.#e)return;let t=this.#t.src,e=c(this.#e).find(r=>r.querySelector("a[href]").href===t);this.#e.querySelectorAll("li[data-audio-active]").forEach(r=>{r!==e&&r.removeAttribute("data-audio-active")}),e?.setAttribute("data-audio-active","")}#z(){if(!this.#e)return;let t=this.hasAttribute("loop");if(!this.hasAttribute("shuffle")){let o=S(this.#e,{loop:t});o&&this.#y(o);return}let e=c(this.#e),r=this.#e.querySelector("li[data-audio-active]");r&&this.#u.add(r);let i=e.filter(o=>!this.#u.has(o));if(!i.length){if(this.#u.clear(),!t)return;i=e.length>1?e.filter(o=>o!==r):e}let s=i[Math.floor(Math.random()*i.length)];s&&this.#y(s)}#p(){let t=this.#t.currentTime,e=this.#t.duration||0,r=e?t/e*100:0;this.#x.textContent=this.#m(t),this.#T(t,e),!this.#f&&(this.#n.value=String(r),this.#i.style.width=`${r}%`)}#T(t,e){this.#n.setAttribute("aria-valuetext",`${this.#m(t)} of ${this.#m(e)}`)}#g(){let t=this.#t.duration||0;this.#A.textContent=this.#m(t)}#w(){if(!this.#o)return;if(this.#e){let r=this.#e.querySelector("li[data-audio-active] a");if(r){this.#o.textContent=r.textContent;return}}let t=this.#t.src||this.#t.currentSrc||this.#t.querySelector("source")?.src||"",e=t?t.split("/").pop().split(/[?#]/)[0]:"";this.#o.textContent=e.replace(/\.[^.]+$/,"").replace(/[-_]/g," ")}#m(t){return T(t,u(this))}#b(t,e){this.dispatchEvent(new CustomEvent(t,{bubbles:!0,composed:!0,detail:e}))}};g("audio-player",p);export{p as AudioPlayerElement};
//# sourceMappingURL=audio-player.js.map
