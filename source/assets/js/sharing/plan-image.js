import { skillIconURL } from "../shared/paths.js";
import { cardEdge, clearSegment, localDetour } from "../tree/connection-geometry.js";

// Match overview slots, including gaps and unlearned skills. Exclude storage and comparison data.
export function imagePlan(family, layout, {levels}, remaining, columns) {
  const groups = layout.map((row, index) => ({
    job: family.jobs[index].name, remaining: remaining[index],
    skills: row.map(({id, name, officialId, slot, prerequisites, unavailable}) => ({
      id, name, officialId, slot, level: unavailable ? null : levels[id],
      prerequisites: prerequisites.map(([parent, required]) => [parent, required]),
    })),
  }));
  return {job: family.name, groups, columns};
}

async function loadIcon(id) {
  const image = new Image();
  image.src = skillIconURL(id);
  try { await image.decode(); return image; }
  catch { return null; }
}

// Route through empty grid lanes. Cross-job edges use the right margin to avoid headings.
function connections(ctx, cards) {
  const tracks = new Map(), segments = [];
  for (const to of cards.values()) {
    for (const [id, required] of to.skill.prerequisites) {
      const from = cards.get(id);
      if (!from) continue;
      const cross = from.group !== to.group;
      const a = cardEdge(from, to), b = cardEdge(to, from);
      let points;
      if (cross) {
        const x = from.left + from.width / 2, y = from.bottom + 12;
        const end = to.left + to.width / 2, top = to.top - 12;
        const lane = 1622 + id % 5 * 6;
        points = [{x,y:from.bottom},{x,y},{x:lane,y},{x:lane,y:top},{x:end,y:top},{x:end,y:to.top}];
      } else {
        points = clearSegment(a, b, cards.values(), segments, from, to)
          ? [a,b] : localDetour(from, to, 26, tracks, 26);
      }
      const active = from.skill.level >= required && to.skill.level > 0;
      ctx.strokeStyle = active ? "#6ddcca" : "#496778";
      ctx.lineWidth = active ? 4 : 3;
      ctx.setLineDash(cross ? [8,6] : []);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i=1; i<points.length; ++i) {
        ctx.lineTo(points[i].x,points[i].y);
        segments.push([points[i-1],points[i]]);
      }
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
}

async function png({job, groups, columns}) {
  const cards = new Map(), headings = [];
  const width = 1660, colWidth = 226, rowHeight = 112;
  let y = 124;
  for (const group of groups) {
    headings.push({group,y});
    y += 76;
    for (const skill of group.skills) {
      const left = 42 + skill.slot % columns * colWidth;
      const top = y + Math.floor(skill.slot / columns) * rowHeight;
      cards.set(skill.id, {left,top,right:left+200,bottom:top+86,width:200,height:86,skill,group});
    }
    y += (Math.floor((group.skills.at(-1)?.slot ?? 0) / columns) + 1) * rowHeight;
  }
  const icons = new Map(await Promise.all([...cards].map(async ([id,c]) => [id,await loadIcon(c.skill.officialId)])));
  const height = y + 58, scale = Math.min(1,4096 / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale,scale);
  ctx.fillStyle = "#0c1c23";
  ctx.fillRect(0,0,width,height);
  const mint = "#89edd9", white = "#f5fafb", muted = "#a8c0ca";
  function label(text, x, y, size, color, max, align="left") {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = align;
    ctx.fillText(text,x,y,max);
  }
  ctx.fillStyle = "#153339";
  ctx.fillRect(0,0,width,116);
  label(job,40,58,48,white,1060);
  label("すきるの樹",1596,58,34,mint,400,"right");
  for (const {group,y} of headings) {
    label(group.job,42,y+33,32,mint,1000);
    label("残り " + group.remaining + " pt",1596,y+33,27,muted,320,"right");
  }
  connections(ctx,cards);
  for (const [id,{left,top,skill}] of cards) {
    const learned = skill.level > 0;
    ctx.fillStyle = learned ? "#193f42" : "#152932";
    ctx.strokeStyle = learned ? mint : "#354f5a";
    ctx.lineWidth = learned ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(left,top,200,86,11);
    ctx.fill();
    ctx.stroke();
    const icon = icons.get(id);
    if (icon) {
      ctx.globalAlpha = learned ? 1 : .6;
      ctx.drawImage(icon,left+22,top+7,42,42);
      ctx.globalAlpha = 1;
    }
    label(skill.level === null ? "–" : "Lv " + skill.level,left+169,top+29,30,learned?mint:muted,96,"right");
    label(skill.name,left+100,top+65,21,learned?white:muted,185,"center");
  }
  label("turgure.github.io/ro-skill-no-ki",42,height-33,22,muted,620);
  return new Promise((resolve,reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(new Error("PNG export failed")), "image/png"));
}

export function setupImageShare({family,layout,columns,readCurrent,pointUsage}) {
  if (!navigator.share || !navigator.canShare) return;
  try {
    if (!navigator.canShare({files:[new File([""],"tree.png",{type:"image/png"})]})) return;
  } catch { return; }
  const option = document.querySelector("#attach-overview");
  const dialog = document.querySelector("#image-dialog");
  const notice = document.querySelector("#image-notice");
  const preview = document.querySelector("#image-preview");
  const send = document.querySelector("#image-send");
  let current;
  function clear() {
    if (current?.url) URL.revokeObjectURL(current.url);
    current = null;
    preview.parentElement.hidden = true;
    preview.removeAttribute("src");
    send.disabled = true;
  }
  function update() {
    if (!current) return;
    const attached = option.checked && current.withImage;
    preview.parentElement.hidden = !attached;
    option.disabled = current.busy || current.failed;
    send.disabled = current.busy || (option.checked && !attached);
    send.textContent = option.checked ? "画像付きで共有" : "画像なしで共有";
    if (current.failed) notice.textContent = "画像を添付できません。投稿文とURLだけで共有できます。";
    else if (!option.checked) notice.textContent = "投稿文と共有用URLだけを共有します。";
    else notice.textContent = attached
      ? "現在の構成を投稿文・共有用URLと一緒に渡します。保存メモは含まれません。"
      : "全体表示の画像を作成しています…";
  }
  function fallback() {
    current.failed = true;
    option.checked = false;
    update();
  }
  option.addEventListener("change", update);
  dialog.addEventListener("close", () => { if (!dialog.open) clear(); });
  send.addEventListener("click",async () => {
    const request = current;
    if (!request || send.disabled) return;
    const data = option.checked ? request.withImage : request.post;
    if (!data) return;
    request.busy = true;
    update();
    try {
      // The actual call must stay in this user gesture, after PNG generation.
      await navigator.share(data);
      if (current === request) dialog.close();
    } catch (error) {
      if (current !== request || !dialog.open) return;
      request.busy = false;
      update();
      if (error?.name === "AbortError") return;
      if (data.files) fallback();
      else notice.textContent = "共有画面を開けませんでした。「URLをコピー」をお試しください。";
    }
  });

  async function prepare(request) {
    try {
      const state = readCurrent();
      const usage = pointUsage(state.levels,state.jobLimits);
      const snapshot = imagePlan(family,layout,state,usage.remaining,columns);
      const blob = await png(snapshot);
      if (current !== request || !dialog.open) return;
      const file = new File([blob],"すきるの樹-"+snapshot.job+".png",{type:"image/png"});
      const data = {...request.post,files:[file]};
      if (!navigator.canShare({files:[file]}) || !navigator.canShare(data)) return fallback();
      request.url = URL.createObjectURL(file);
      preview.alt = snapshot.job + "の全体表示　" + snapshot.groups.map(group => group.job + " " +
        group.skills.filter(s=>s.level>0).map(s=>s.name+" Lv "+s.level).join("、")).join(" ／ ");
      preview.src = request.url;
      await preview.decode();
      if (current !== request || !dialog.open) return;
      preview.parentElement.scrollTop = 0;
      request.withImage = data;
      update();
    } catch {
      if (current === request && dialog.open) fallback();
    }
  }
  return post => {
    clear();
    option.checked = true;
    current = {post, busy:false, failed:false};
    update();
    dialog.showModal();
    void prepare(current);
    return true;
  };
}
