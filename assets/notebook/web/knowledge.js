"use strict";

// Both the reader and Markdown export consume the same sections.
function buildStudyGuide(items, isDemo) {
  const groups = new Map();
  const legacy = [];
  const ordered = [...items].sort((a, b) =>
    b.repeats - a.repeats || Date.parse(b.mistakeAt) - Date.parse(a.mistakeAt) || a.id.localeCompare(b.id));
  for (const q of ordered) {
    if (!q.knowledgePoints?.length) {
      legacy.push(q);
      continue;
    }
    for (const point of q.knowledgePoints) {
      const key = point.name.normalize("NFC").trim().replace(/\s+/g, " ");
      if (!groups.has(key)) groups.set(key, {
        name:key, concepts:new Set(), methods:new Set(), checks:new Set(), questions:new Set(), textbooks:new Set(), repeats:0
      });
      const group = groups.get(key);
      group.concepts.add(point.concept);
      group.methods.add(point.method);
      group.checks.add(point.check);
      for (const source of point.sources || []) {
        group.textbooks.add(source.book + " · " + source.section);
      }
      if (!group.questions.has(q)) {
        group.questions.add(q);
        group.repeats += q.repeats;
      }
    }
  }
  const topics = [...groups.values()].sort((a,b) =>
    b.repeats - a.repeats || b.questions.size - a.questions.size || a.name.localeCompare(b.name,"zh-CN"));
  const source = isDemo ? "示例题库" : "我的错题";
  const guide = {
    title:source + " · 错题知识点手册",
    summary:items.length + " 道错题 · " + topics.length + " 个知识点" + (legacy.length ? " · "+legacy.length+" 道待细化" : ""),
    sections:[]
  };
  if (!ordered.length) return guide;

  const text = (label, value) => ({label, text:value});
  const related = questions => ({label:"关联错题", questions:[...questions]});
  const first = topics[0];
  const firstQuestion = first ? [...first.questions][0] : ordered[0];
  const route = [];
  if (first) {
    const reason = first.repeats
      ? "关联 "+first.questions.size+" 道题，累计重错 "+first.repeats+" 次。"
      : "关联 "+first.questions.size+" 道题。";
    route.push(text("先理解概念","从「"+first.name+"」开始。"+reason+"先用自己的话说明这个知识点在什么条件下成立。"));
  } else {
    route.push(text("先识别考点","从《"+firstQuestion.title+"》开始，圈出已知条件和所求量，写出联系两者的定义或定理。"));
  }
  route.push(text("再独立重做","合上答案重做《"+firstQuestion.title+"》，在每个关键等式旁写出依据。对照原解析，标出第一次出现分歧的步骤。"));
  route.push(text("最后检验迁移",first ? [...first.checks][0]+" 隔天遮住笔记再做一次，在原题的人工记录里写下仍需提示的步骤。" : "改变原题中的一个条件，判断解法中哪一步要跟着改变，再用原题检验自己的判断。"));
  guide.sections.push({title:"学习思路", blocks:route});

  for (const group of topics) {
    const blocks=[];
    for (const [label,values] of [["概念与条件",group.concepts],["学习方法",group.methods],["自测",group.checks]]) {
      values.forEach(value=>blocks.push(text(label,value)));
    }
    for (const q of group.questions) {
      if (q.note.trim()) blocks.push(text("我的错因","《"+q.title+"》"+q.note.trim()));
    }
    if (group.textbooks.size) blocks.push(text("教材来源", [...group.textbooks].join("\n")));
    blocks.push(related(group.questions));
    guide.sections.push({title:group.name, blocks});
  }
  if (legacy.length) {
    const blocks=[text("整理进度","以下旧题尚未单独标注知识点。可请 AI 助手 根据原题补充知识点、学习方法和自测题。")];
    for (const q of legacy) {
      blocks.push(text(q.title,q.analysis));
      if (q.note.trim()) blocks.push(text("我的错因",q.note.trim()));
      blocks.push(related([q]));
    }
    guide.sections.push({title:"待细化的错题",blocks});
  }
  return guide;
}

function guideMarkdown(guide) {
  const lines=["# "+guide.title,"",guide.summary,""];
  for (const section of guide.sections) {
    lines.push("## "+section.title,"");
    for (const block of section.blocks) {
      const value=block.questions ? block.questions.map(q=>"《"+q.title+"》").join("、") : block.text;
      lines.push("**"+block.label+"**","",value,"");
    }
  }
  return lines.join("\n");
}

function openRelatedQuestion(id) {
  state.chapter="";
  state.expanded=id;
  $("#search").value="";
  setPage("overview");
  const target=document.getElementById("question-"+id);
  target?.scrollIntoView({block:"start"});
  target?.focus({preventScroll:true});
}

function renderStudyGuide() {
  const guide=buildStudyGuide(current(),state.mode==="examples");
  const paper=$("#studycontent");
  paper.replaceChildren();
  $("#studycount").textContent=guide.summary;
  $("#exportstudy").disabled=!guide.sections.length;
  for (const [id,mode] of [["studymine","questions"],["studydemo","examples"]]) {
    const active=mode===state.mode;
    $("#"+id).classList.toggle("selected",active);
    $("#"+id).setAttribute("aria-pressed",active);
  }
  if (!guide.sections.length) {
    paper.classList.add("empty");
    paper.append(node("strong","","还没有可整理的错题"),node("p","","导入第一份题目后，在这里查看自己的知识点和学习方法。"),button("查看导入步骤","secondary",openGuide));
    return;
  }
  paper.classList.remove("empty");
  const index=node("nav","study-index"); index.setAttribute("aria-label","文档目录");
  index.append(node("strong","","文档目录"));
  paper.append(index);
  for (const section of guide.sections) {
    const part=node("section","study-section");
    const title=node("h2","",section.title); title.tabIndex=-1;
    index.append(button(section.title,"",()=>{ title.focus({preventScroll:true}); title.scrollIntoView({block:"start"}); }));
    part.append(title);
    for (const block of section.blocks) {
      const field=node("div","study-block"); field.append(node("h3","",block.label));
      if (block.questions) {
        const links=node("div","study-links");
        for (const q of block.questions) links.append(button(q.title+" ↗","quiet",()=>openRelatedQuestion(q.id)));
        field.append(links);
      } else {
        field.append(math(node("p","rich"),block.text));
      }
      part.append(field);
    }
    paper.append(part);
  }
}

function downloadStudyGuide() {
  const guide=buildStudyGuide(current(),state.mode==="examples");
  if (!guide.sections.length) return;
  const url=URL.createObjectURL(new Blob([guideMarkdown(guide)],{type:"text/markdown;charset=utf-8"}));
  const link=node("a");
  link.href=url; link.download=guide.title.replace(" · ","-")+".md";
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
