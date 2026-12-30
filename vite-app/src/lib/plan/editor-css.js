// The look of the plan editor (one style block, added to the page when the editor opens)
export const EDITOR_CSS = `
.pe{position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;background:#ece6e0;color:#1c1010;font:14px/1.35 Inter,"Helvetica Neue",Arial,sans-serif;-webkit-user-select:none;user-select:none;touch-action:manipulation;overscroll-behavior:none;-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none}
.pe *{box-sizing:border-box}
.pe button{font:inherit;color:inherit;cursor:pointer}
.pe-top{display:flex;align-items:center;gap:8px;padding:8px 10px;background:linear-gradient(90deg,#7a1010,#c01818);color:#fff;flex:0 0 auto}
.pe-top .pe-btn{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.35);color:#fff}
.pe-top .pe-btn:disabled{opacity:.4}
.pe-title{flex:1 1 0;min-width:5em;display:flex;flex-direction:column}
.pe-top .pe-btn[data-act="done"]{white-space:nowrap;flex:0 0 auto}
.pe-titlein{background:transparent;border:0;border-bottom:1px dashed rgba(255,255,255,.5);color:#fff;font:700 16px/1.2 Inter,sans-serif;padding:2px 0;width:100%;min-width:0;user-select:text;-webkit-user-select:text}
.pe-titlein::placeholder{color:rgba(255,255,255,.7)}
.pe-sub{font-size:11px;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pe-save{font-size:11px;opacity:.9;flex:0 1 auto;max-width:9em;text-align:right;line-height:1.15}
.pe-save.err{max-width:15em;font-weight:700;opacity:1}
@media (max-width:640px){.pe-save{font-size:0;width:12px;height:12px;max-width:12px;flex:0 0 12px;border-radius:50%;background:#7bd88f;opacity:1;box-shadow:0 0 0 2px rgba(255,255,255,.4)}.pe-save.wait{background:#ffc857}.pe-save.err{font-size:10px;width:auto;height:auto;max-width:9em;flex:0 1 auto;border-radius:0;background:none;box-shadow:none}}
.pe-btn{min-height:40px;min-width:40px;padding:6px 12px;border-radius:8px;border:1px solid #cdbcae;background:#fff;font-weight:600}
.pe-btn.on{background:#7a1010;color:#fff;border-color:#7a1010}
.pe-btn.small{min-height:32px;min-width:32px;padding:3px 9px;font-size:13px}
.pe-btn.danger{border-color:#c01818;color:#c01818}
.pe-main{flex:1;min-height:0;display:grid;grid-template-columns:76px minmax(0,1fr) 310px}
.pe-tools{display:flex;flex-direction:column;gap:4px;padding:8px 6px;background:#fff;border-right:1px solid #d8c8b8;overflow-y:auto}
.pe-tool{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:5px 2px;border-radius:10px;border:1px solid transparent;background:transparent;font-size:11px;font-weight:600;line-height:1.1;text-align:center;min-height:46px}
.pe-tool .ic{font-size:19px;line-height:1;display:flex;align-items:center;justify-content:center;height:21px}
.pe-tool.on{background:#fbe9e0;border-color:#c01818;color:#7a1010}
.pe-stage{position:relative;min-width:0;min-height:0;overflow:hidden;background:#d9d0c8}
.pe-svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block}
.pe-zoom{position:absolute;right:10px;bottom:10px;display:flex;flex-direction:column;gap:6px}
.pe-zoom .pe-btn{box-shadow:0 1px 4px rgba(0,0,0,.25)}
.pe-hint{position:absolute;left:10px;right:70px;bottom:10px;pointer-events:none}
.pe-nopanel .pe-main{grid-template-columns:76px minmax(0,1fr)}
.pe-nopanel .pe-panel{display:none}
.pe:is([data-tool=wall],[data-tool=room],[data-tool=cable],[data-tool=zone],[data-tool=outline],[data-tool=dim],[data-tool=scale],[data-tool=pen],[data-tool=device],[data-tool=text],[data-tool=north]) .pe-svg{cursor:crosshair}
.pe[data-tool=drawing] .pe-svg{cursor:move}
.pe[data-tool=select] .pe-svg [data-oid]{cursor:move}
.pe[data-tool=select] .pe-svg [data-h]{cursor:grab}
.pe[data-tool=select] .pe-svg [data-h="size"]{cursor:nesw-resize}
.pe-phwrap{display:none}
.pe-draftbar[hidden]{display:none}
.pe-steps{margin:4px 0 0;padding-left:20px}
.pe-steps li{margin:3px 0}
.pe-tools{scrollbar-width:none}
.pe-tools::-webkit-scrollbar{display:none}
.pe-draftbar{position:absolute;left:50%;top:10px;transform:translateX(-50%);display:flex;gap:6px;z-index:3;max-width:calc(100% - 80px);flex-wrap:wrap;justify-content:center}
.pe-draftbar .pe-btn{box-shadow:0 1px 6px rgba(0,0,0,.35)}
.pe-tools.more{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 26px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 26px),transparent)}
.pe-hint span{display:inline-block;background:rgba(28,16,16,.86);color:#fff;border-radius:8px;padding:6px 10px;font-size:12.5px;max-width:100%}
.pe-panel{background:#fff;border-left:1px solid #d8c8b8;overflow-y:auto;padding:10px 12px;-webkit-user-select:text;user-select:text}
.pe-panel h3{margin:10px 0 6px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#c01818}
.pe-panel h3:first-child{margin-top:0}
.pe-panel p{margin:4px 0 8px;color:#5a4a4a;font-size:13px}
.pe-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}
.pe-row label{font-size:12px;color:#5a4a4a;min-width:64px}
.pe-in{flex:1;min-width:70px;min-height:36px;border:1px solid #cdbcae;border-radius:8px;padding:5px 9px;font:inherit;background:#fff;user-select:text;-webkit-user-select:text}
.pe-chip{min-height:34px;padding:4px 10px;border-radius:999px;border:1px solid #cdbcae;background:#fff;font-size:12.5px;font-weight:600}
.pe-chip.on{background:#7a1010;color:#fff;border-color:#7a1010}
.pe-sl{margin:8px 0 10px}
.pe-slhead{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pe-slhead label{font-size:12px;color:#5a4a4a;font-weight:600}
.pe-slnum{display:flex;align-items:center;gap:4px;font-size:12.5px;color:#5a4a4a}
.pe-slnum .pe-in.pe-pct{flex:0 0 68px;min-width:0;width:68px;min-height:34px;padding:3px 6px;text-align:right}
.pe-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:32px;margin:4px 0 0;padding:0;background:transparent;cursor:pointer}
.pe-range::-webkit-slider-runnable-track{height:6px;border-radius:3px;background:#e2d3c6}
.pe-range::-moz-range-track{height:6px;border-radius:3px;background:#e2d3c6}
.pe-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:24px;height:24px;margin-top:-9px;border-radius:50%;background:#7a1010;border:3px solid #fff;box-shadow:0 0 0 1px #7a1010,0 1px 4px rgba(0,0,0,.35)}
.pe-range::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#7a1010;border:3px solid #fff;box-shadow:0 0 0 1px #7a1010}
.pe-range:focus-visible{outline:2px solid #e08830;outline-offset:2px}
.pe-sl .pe-row{margin:4px 0 0}
.pe-keys{margin:6px 0 0;font-size:12px}
@media (pointer:coarse){.pe-range{height:44px}.pe-range::-webkit-slider-thumb{width:30px;height:30px;margin-top:-12px}.pe-range::-moz-range-thumb{width:24px;height:24px}}
.pe-pal{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.pe-sym{display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px 2px;border:1px solid #d8c8b8;border-radius:8px;background:#fff;font-size:10.5px;line-height:1.15;text-align:center;min-height:62px}
.pe-sym.on{border-color:#c01818;background:#fbe9e0}
.pe-list{display:flex;flex-direction:column;gap:4px;max-height:220px;overflow-y:auto;overflow-x:hidden;border:1px solid #e6d8cc;border-radius:8px;padding:4px}
.pe-li{display:flex;gap:8px;align-items:center;padding:5px 7px;border-radius:6px;border:1px solid transparent;background:#fbf7f3;font-size:12.5px;text-align:left}
.pe-li.on{border-color:#c01818;background:#fbe9e0}
.pe-li .num{font-weight:800;min-width:28px;color:#7a1010}
.pe-li .st{margin-left:auto;font-size:11px;color:#1a6b40;white-space:nowrap;flex:none}
.pe-li .st.no{color:#9a7858}
.pe-dirs{display:grid;grid-template-columns:repeat(3,32px);gap:3px}
.pe-dirs button{min-height:30px;border:1px solid #cdbcae;border-radius:6px;background:#fff;font-size:12px}
.pe-dirs button.on{background:#7a1010;color:#fff;border-color:#7a1010}
.pe-note{margin:8px 0;padding:6px 9px;border-left:3px solid #e08830;background:#fdf5ec;font-size:12px;color:#5a4a4a}
.pe-warn{border-left-color:#c01818;background:#fdecec;color:#7a1010}
.pe-modal{position:absolute;inset:0;background:rgba(28,16,16,.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:5}
.pe-card{background:#fff;border-radius:12px;padding:16px;max-width:420px;width:100%;box-shadow:0 8px 30px rgba(0,0,0,.35);max-height:92vh;overflow:auto;-webkit-user-select:text;user-select:text}
.pe-card h2{margin:0 0 8px;font-size:17px}
.pe-card .pe-row{margin:10px 0}
.pe-menu{position:absolute;top:56px;right:10px;background:#fff;color:#1c1010;border:1px solid #d8c8b8;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.3);padding:6px;display:flex;flex-direction:column;gap:2px;z-index:4;min-width:220px}
.pe-menu button{border:0;background:transparent;text-align:left;padding:9px 10px;border-radius:6px;font-weight:600}
.pe-menu button:hover{background:#fbe9e0}
.pe-prev{max-width:100%;border:1px solid #d8c8b8;border-radius:6px}
.pe-listpage{flex:1;min-height:0;overflow-y:auto;padding:12px;width:100%;max-width:780px;margin:0 auto;-webkit-user-select:text;user-select:text}
.pe-plan{background:#fff;border:1px solid #d8c8b8;border-radius:12px;padding:12px;margin-bottom:10px}
.pe-plan-t{font-weight:800;font-size:16px}
.pe-plan-s{color:#5a4a4a;font-size:12.5px;margin:2px 0 8px}
.pe-use{display:flex;gap:8px;align-items:center;font-weight:600;margin-bottom:6px}
.pe-use input{width:22px;height:22px;accent-color:#7a1010}
.pe-empty{text-align:center;color:#5a4a4a;padding:28px 12px}
@media (pointer:coarse){.pe .pe-in,.pe select{font-size:16px}}
@media (max-width:820px){
  .pe-main{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto auto}
  .pe-nopanel .pe-main{grid-template-columns:minmax(0,1fr)}
  .pe-tools{flex-direction:row;overflow-x:auto;overflow-y:hidden;border-right:0;border-top:1px solid #d8c8b8;order:2;padding:6px;gap:3px;scroll-snap-type:x proximity}
  .pe-tools.more{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 30px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 30px),transparent)}
  .pe-tool{min-width:62px;flex:0 0 auto;scroll-snap-align:start}
      .pe-panel{order:3;border-left:0;border-top:1px solid #d8c8b8;max-height:38vh;padding-top:0}
  .pe-phwrap{display:flex;position:sticky;top:0;z-index:1;width:calc(100% + 24px);margin:0 -12px 6px;align-items:center;gap:4px;background:#fff;border-bottom:1px solid #eadfd4}
  .pe-phead{display:flex;flex:1 1 auto;min-width:0;min-height:40px;align-items:center;padding:0 0 0 14px;background:transparent;border:0;font-weight:800;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#c01818;text-align:left}
  .pe-phead span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .pe-pq{display:flex;gap:4px;flex:0 0 auto}
  .pe-q{min-height:32px;padding:3px 8px;border-radius:8px;border:1px solid #cdbcae;background:#fff;font-size:13px;font-weight:700;letter-spacing:0;text-transform:none}
  .pe-q.danger{border-color:#c01818;color:#c01818}
  .pe-q.pe-qs{min-width:30px;padding:3px 6px;font-size:16px;line-height:1}
  .pe-pchev{flex:0 0 auto;min-width:44px;min-height:40px;border:0;background:transparent;font-size:14px;color:#c01818}
  .pe-phwrap + h3{display:none}
  .pe .pe-in,.pe select{font-size:16px}
  .pe-nopanel .pe-panel{display:block;max-height:41px;overflow:hidden}
  .pe-zoom [data-act="panel"]{display:none}
  .pe-stage{order:1}
  .pe-hint{right:62px}
}
`;

// Adds the style block once (the editor, the plans list and the import dialog all use it)
export function addEditorCss() {
  if (typeof document === 'undefined' || document.getElementById('plan-editor-css')) return;
  const st = document.createElement('style');
  st.id = 'plan-editor-css';
  st.textContent = EDITOR_CSS;
  document.head.appendChild(st);
}
