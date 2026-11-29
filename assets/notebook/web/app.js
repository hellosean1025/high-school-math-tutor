"use strict";

const $ = (selector) => document.querySelector(selector);
const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  import: '<path d="M12 15V3m-4 4 4-4 4 4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  notebook: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18m3-12h5m-5 4h4M3 7h3m-3 5h3m-3 5h3"/>',
  book: '<path d="M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/>',
  repeat: '<path d="M4 10a8 8 0 0 1 14-4l2 2m0-5v5h-5m5 6a8 8 0 0 1-14 4l-2-2m0 5v-5h5"/>',
  search: '<circle cx="10.3" cy="10.3" r="6.6"/><path d="m15.2 15.2 5 5"/>',
  sort: '<path d="M3 6h14M3 11h10M3 16h6m9-6v11m-3-3 3 3 3-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', right: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m5 9 7 7 7-7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  drive: '<path d="m5 5-3 10v4h20v-4L19 5ZM2 15h20m-6 2h1"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>'
};
function icon(name) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("class", "ico");
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = icons[name];
  return el;
}
document.querySelectorAll("[data-icon]").forEach(el => el.replaceWith(icon(el.dataset.icon)));
function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
function button(text, cls, action) {
  const el = node("button", cls, text);
  el.type = "button";
  el.addEventListener("click", action);
  return el;
}
function math(el, text, preview = false) {
  const parts = (text || "").split(/(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+\$)/g);
  parts.forEach((part, i) => {
    if (i % 2 === 0 || !window.katex) { el.append(part); return; }
    const display = part.startsWith("$$") || part.startsWith("\\[");
    const n = part.startsWith("\\") || display ? 2 : 1;
    const span = node("span");
    katex.render(part.slice(n, -n), span, {displayMode: display && !preview, throwOnError: false, trust: false, output:"htmlAndMathml"});
    el.append(span);
  });
  return el;
}

const themes = [
  ["ƒ", "#597351", "#edf3e8", "#dce6d8", "#aec29b"],
  ["◇", "#51788b", "#eaf1f5", "#dce7eb", "#94b8c3"],
  ["Σ", "#9a7843", "#f7f1e1", "#ece3ca", "#d5ba7f"],
  ["∿", "#826c92", "#f2edf5", "#e7dfee", "#b8a0c9"],
  ["P", "#a36f57", "#f7eee8", "#ecdfd6", "#cda68b"]
];
const known = ["函数与导数","解析几何","数列","三角函数","概率与统计"];
function theme(chapter, el) {
  const i = known.indexOf(chapter);
  const [glyph,tone,pale,edge,dot] = themes[i < 0 ? [...chapter].reduce((n,c) => n+c.codePointAt(0),0)%themes.length : i];
  Object.entries({tone,pale,edge,dot}).forEach(([k,v]) => el.style.setProperty("--"+k,v));
  return glyph;
}
const state = {questions:[], examples:[], mode:"questions", chapter:"", expanded:null, token:""};
state.page = location.hash === "#knowledge" ? "knowledge" : "overview";
const drafts = new Map();
const pending = new Set();
const current = () => state[state.mode];
const dateFmt = new Intl.DateTimeFormat("sv-SE", {year:"numeric",month:"2-digit",day:"2-digit"});
const stamp = s => new Date(s).toLocaleString("zh-CN", {hour12:false});
$("#today").textContent = new Date().toLocaleDateString("zh-CN",{year:"numeric",month:"long",day:"numeric",weekday:"long"});

function closeSide() { $("#side").classList.remove("open"); $("#shade").hidden = true; }
$("#menu").onclick = () => { $("#side").classList.add("open"); $("#shade").hidden = false; };
$("#shade").onclick = closeSide;
function openGuide() { closeSide(); $("#guide").showModal(); }
$("#heroimport").onclick = $("#navguide").onclick = openGuide;
$("#guide .close").onclick = () => $("#guide").close();
$("#guide").onclick = e => { if (e.target === $("#guide") && !e.target.matches(":hover")) $("#guide").close(); };
$("#copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("#prompt").textContent); $("#copy").textContent = "已复制"; }
  catch { const range=document.createRange(); range.selectNodeContents($("#prompt")); const selection=window.getSelection(); selection.removeAllRanges(); selection.addRange(range); $("#copy").textContent="请复制选中文字"; }
};
$("#guide").addEventListener("close", () => $("#copy").replaceChildren(icon("copy"), "复制指令"));
function notify(message) {
  $("#toast").textContent = message; $("#toast").hidden = false;
  clearTimeout(notify.timer); notify.timer = setTimeout(() => $("#toast").hidden = true, 2600);
}
function selectMode(mode) {
  state.mode=mode; state.chapter=""; state.expanded=null; $("#search").value=""; render();
}
$("#mine").onclick = () => selectMode("questions");
$("#demo").onclick = () => selectMode("examples");
function setPage(page) {
  state.page = page;
  const hash = page === "knowledge" ? "#knowledge" : "#overview";
  if (location.hash !== hash) history.pushState(null,"",hash);
  closeSide(); render(); window.scrollTo(0,0);
}
window.addEventListener("hashchange", () => {
  state.page = location.hash === "#knowledge" ? "knowledge" : "overview";
  closeSide(); render();
});
$("#overview").onclick = () => { state.chapter=""; $("#search").value=""; setPage("overview"); };
$("#navknowledge").onclick = () => { state.chapter=""; setPage("knowledge"); };
$("#studymine").onclick = () => selectMode("questions");
$("#studydemo").onclick = () => selectMode("examples");
$("#exportstudy").onclick = downloadStudyGuide;
$("#search").oninput = renderRows;
$("#sort").onchange = renderRows;

function render() {
  const items = current();
  const counts = new Map();
  items.forEach(q => counts.set(q.chapter,(counts.get(q.chapter)||0)+1));
  $("#total").textContent = items.length;
  $("#topics").textContent = counts.size;
  $("#times").textContent = items.reduce((n,q)=>n+q.repeats,0);
  $("#countlabel").textContent = state.mode === "examples" ? "示例错题" : "收录错题";
  for (const [id,mode] of [["mine","questions"],["demo","examples"]]) {
    const active = state.mode===mode;
    $("#"+id).classList.toggle("selected",active); $("#"+id).setAttribute("aria-pressed",active);
  }
  const reading = state.page === "knowledge";
  $("#overviewpage").hidden = reading;
  $("#knowledgepage").hidden = !reading;
  $(".crumb strong").textContent = reading ? "错题洞察分析" : "错题总览";
  $("#navknowledge").classList.toggle("active", reading);
  $("#overview").classList.toggle("active", !reading && !state.chapter);
  $("#chapters").replaceChildren();
  counts.forEach((count,chapter) => {
    const b = button("", "nav chapter-nav", () => {
      state.chapter = state.chapter === chapter ? "" : chapter;
      setPage("overview"); $(".collection").scrollIntoView({block:"start"});
    });
    theme(chapter,b); b.classList.toggle("active",!reading && state.chapter===chapter);
    b.append(node("span","dot"),node("span","",chapter),node("span","num",count));
    $("#chapters").append(b);
  });
  if (!counts.size) $("#chapters").append(node("p","sidehint","导入错题后显示章节"));
  if (reading) renderStudyGuide();
  else renderRows();
}
function relatedKnowledge(q) {
  return (q.knowledgePoints || []).flatMap(point => {
    const sources = point.sources || [];
    return sources.length ? sources.map(source => ({
      label: source.book + " · " + point.name,
      section: source.section
    })) : [{label: point.name, section: "教材待补充"}];
  });
}

function renderRows() {
  const query = $("#search").value.trim().toLowerCase();
  const items = current().filter(q => (!state.chapter || q.chapter===state.chapter) &&
    [q.title, q.content, ...relatedKnowledge(q).flatMap(item => [item.label, item.section])].join(" ").toLowerCase().includes(query));
  const sort = $("#sort").value;
  items.sort((a,b) => (sort==="repeat" && b.repeats-a.repeats) ||
    Date.parse(sort==="updated"?b.updatedAt:b.mistakeAt)-Date.parse(sort==="updated"?a.updatedAt:a.mistakeAt) ||
    a.id.localeCompare(b.id));
  $("#rows").replaceChildren(...items.map(row));
  if (!items.length) {
    const empty=node("div","empty");
    if (current().length) {
      empty.append(node("strong","","没有匹配的错题"),button("清除筛选","secondary",()=>{state.chapter="";$("#search").value="";render();}));
    } else {
      empty.append(node("strong","","还没有收录错题"),node("div","","在 AI 助手 中发送第一道题的截图或文档。"),button("查看导入步骤","secondary",openGuide));
    }
    $("#rows").append(empty);
  }
  $("#foot").replaceChildren(node("span","",(state.chapter ? state.chapter+" · " : "")+"共 "+items.length+" 道题"),
    node("span","",state.mode==="examples" ? "示例记录独立保存" : "个人错题库"));
}
function row(q) {
  const wrapper=node("article","record");
  const entry=button("","entry entrygrid",() => {
    state.expanded = state.expanded===q.id ? null : q.id;
    renderRows();
    document.getElementById("question-"+q.id)?.focus({preventScroll:true});
  });
  entry.id="question-"+q.id;
  const open=state.expanded===q.id;
  entry.setAttribute("aria-expanded",open);
  entry.setAttribute("aria-label",(open?"收起":"展开")+"："+q.title);
  const glyph=theme(q.chapter,wrapper);
  const title=node("div","qname");
  const desc=node("div");
  desc.append(node("strong","",q.title),math(node("small"),q.content,true));
  title.append(node("span","qicon",glyph),desc);
  const repeat=node("span","repeat"+(q.repeats?" repeated":""));
  repeat.append(icon("repeat"),q.repeats+" 次");
  const related = relatedKnowledge(q);
  const preview = node("span", "related-cell", related.length
    ? related[0].label + (related.length > 1 ? " 等" + related.length + "项" : "")
    : "待补充");
  preview.title = related.map(item => item.label).join("\n");
  entry.append(title,node("span","badge",q.chapter),preview,node("span","date",dateFmt.format(new Date(q.mistakeAt))),
    repeat,icon("right"));
  wrapper.append(entry);
  if (open) wrapper.append(detail(q));
  return wrapper;
}
function linkFor(asset, page) {
  const link=node("a","source");
  link.href="/attachments/"+encodeURIComponent(asset.file);
  if (/\.pdf$/i.test(asset.file) && /^\d+$/.test(page || "")) link.href+="#page="+page;
  link.target="_blank"; link.rel="noopener";
  return link;
}
function detail(q) {
  const area=node("section","detail"), box=node("div","detail-inner");
  area.append(box);
  box.append(node("h3","","题目内容"),math(node("div","rich"),q.content));
  const asset=q.image || (q.source && /\.(png|jpe?g|webp|gif)$/i.test(q.source.file) ? q.source : null);
  if (asset) {
    const link=linkFor(asset), img=node("img");
    img.src=link.href; img.alt=q.title+" · 点击查看原图"; img.loading="lazy";
    link.append(img); box.append(link);
  }
  if (q.source) {
    const link=linkFor(q.source,q.page);
    link.textContent="查看原始材料 · "+q.source.name+(q.page?" · 第 "+q.page+" 页":"")+" ↗";
    box.append(link);
  }
  const related = relatedKnowledge(q);
  const references = node("ul", "related-details");
  for (const item of related) {
    references.append(node("li", "", item.label + "（" + item.section + "）"));
  }
  box.append(node("h3", "", "相关知识点"), related.length ? references : node("p", "", "待补充"));
  const answer=node("details","answer");
  answer.append(node("summary","","查看答案 · "+q.answerSource),math(node("div","rich"),q.answer||"待补充"));
  box.append(answer,node("h3","","错误原因 · AI 分析"),math(node("div","rich"),q.analysis));
  const textarea=node("textarea");
  const label=node("label","","错误原因 · 人工记录"); label.htmlFor="note-"+q.id;
  const heading=node("h3"); heading.append(label);
  textarea.id=label.htmlFor; textarea.maxLength=20000; textarea.value=drafts.get(q.id)?.value ?? q.note;
  textarea.placeholder="这道题错在哪里？写下下次要留意的步骤…";
  const feedback=node("span","feedback"); feedback.setAttribute("role","status");
  textarea.oninput=() => {
    if (textarea.value===q.note) drafts.delete(q.id);
    else drafts.set(q.id,{value:textarea.value,previous:drafts.get(q.id)?.previous ?? q.note});
    feedback.textContent=drafts.has(q.id)?"尚未保存":"";
  };
  const actions=node("div","actions");
  const save=button("保存记录","primary",() => mutate(q,"note",{note:textarea.value,previous:drafts.get(q.id)?.previous ?? q.note},feedback));
  const repeat=button("又错一次","secondary",() => mutate(q,"repeat",{previous:q.repeats},feedback));
  repeat.prepend(icon("repeat"));
  if (pending.has(q.id)) save.disabled=repeat.disabled=textarea.disabled=true;
  if (drafts.has(q.id)) feedback.textContent="尚未保存";
  actions.append(save,feedback);
  const end=node("div","detail-end");
  end.append(node("div","","错题时间 "+stamp(q.mistakeAt)+"　·　更新 "+stamp(q.updatedAt)+"　·　重复 "+q.repeats+" 次"),repeat);
  box.append(heading,textarea,actions,end);
  return area;
}
async function mutate(q,action,body,feedback) {
  if (pending.has(q.id)) return;
  pending.add(q.id);
  const controls=feedback.closest(".detail").querySelectorAll("button,textarea");
  controls.forEach(el=>el.disabled=true);
  try {
    const res=await fetch("/api/questions/"+q.id+"/"+action,{method:"POST",headers:{"Content-Type":"application/json","X-Notebook-Token":state.token},body:JSON.stringify(body)});
    const record=await res.json();
    if (!res.ok) throw Error(record.error || "保存失败");
    Object.assign(q,record);
    if (action==="note") drafts.delete(q.id);
    pending.delete(q.id); render();
    notify(action==="note"?"人工记录已保存":"已登记一次重复错误");
  } catch(error) {
    pending.delete(q.id); controls.forEach(el=>el.disabled=false);
    feedback.classList.add("error"); feedback.textContent=error.message;
    notify(error.message);
  }
}
window.addEventListener("beforeunload",e=>{if(drafts.size || pending.size){e.preventDefault();e.returnValue="";}});

function plot() {
  const canvas=$("#graph"), rect=canvas.getBoundingClientRect();
  if (!rect.width) return;
  const dpr=window.devicePixelRatio||1;
  canvas.width=Math.round(rect.width*dpr); canvas.height=Math.round(rect.height*dpr);
  const ctx=canvas.getContext("2d"); ctx.scale(dpr,dpr);
  const w=rect.width,h=rect.height,s=Math.min(w/7.1,h/4.75),ox=w*.46,oy=h*.61;
  const xy=(x,y)=>[ox+x*s,oy-y*s];
  function line(x1,y1,x2,y2,color,width=1,dash=[]) {
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();
    ctx.moveTo(...xy(x1,y1));ctx.lineTo(...xy(x2,y2));ctx.stroke();ctx.setLineDash([]);
  }
  function label(t,x,y,color,font="italic 13px Georgia"){
    ctx.fillStyle=color;ctx.font=font;ctx.fillText(t,...xy(x,y));
  }
  const axis="#91a18a",green="#496e50",red="#ad7851";
  line(-3.2,0,3.35,0,axis);line(0,-1.38,0,2.55,axis);
  line(3.35,0,3.22,.07,axis);line(3.35,0,3.22,-.07,axis);line(0,2.55,.07,2.42,axis);line(0,2.55,-.07,2.42,axis);
  label("x",3.4,-.1,axis);label("y",.12,2.45,axis);label("O",-.28,-.28,axis);
  ctx.fillStyle="#91ac821e";ctx.beginPath();ctx.moveTo(...xy(-1,-.5));ctx.lineTo(...xy(2,1));
  for(let x=2;x>=-1;x-=.025)ctx.lineTo(...xy(x,x*x/2-1));ctx.fill();
  line(-2.6,-1.3,3.05,1.525,red,1.8);
  ctx.strokeStyle=green;ctx.lineWidth=2;ctx.beginPath();
  for(let j=0;j<=200;j++){const x=-2.65+j*5.3/200;const p=xy(x,x*x/2-1);if(j)ctx.lineTo(...p);else ctx.moveTo(...p);}
  ctx.stroke();
  for(const [x,y,t] of [[-1,-.5,"A"],[2,1,"B"]]){
    line(x,0,x,y,axis,1,[3,3]);line(0,y,x,y,axis,1,[3,3]);
    ctx.beginPath();ctx.arc(...xy(x,y),3.1,0,Math.PI*2);ctx.fillStyle=green;ctx.fill();
    label(t,x+(x<0?-.35:.13),y-.30,green);
  }
  if (w > 260) {
    label("y = ½x² − 1",-4.25,1.68,green,"italic 15px Georgia");
    label("y = ½x",2.58,1.82,red,"italic 14px Georgia");
  }
}
new ResizeObserver(plot).observe($("#graph"));
async function load() {
  try {
    const response=await fetch("/api/questions");
    if (!response.ok) throw Error("读取失败");
    Object.assign(state,await response.json());
    state.mode=state.questions.length?"questions":"examples"; render();
  } catch {
    const msg=node("div","empty error","暂时无法读取错题本。请确认启动窗口仍在运行。");
    msg.append(button("重新读取","secondary",load)); $("#rows").replaceChildren(msg);
  }
}
load();
