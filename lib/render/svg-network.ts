/**
 * In-frame repair for one unambiguous geometry error: a flat SVG network
 * whose links were drawn from box center to box center. Preserve the actual
 * paths, listeners, grouping, reading order and authored direction.
 * Decline mixed drawings or ambiguous endpoints before changing any geometry.
 */
export const SVG_NETWORK = String.raw`
function fitNetwork(svg) {
  const children=Array.from(svg.children).filter(e=>!e.matches('defs,title,desc,style'));
  const groups=children.filter(e=>e.localName==='g');
  const paths=children.filter(e=>e.localName==='path');
  if (groups.length<2 || groups.length>64 || !paths.length || paths.length>100 ||
      children.some(e=>!e.matches('g,path,rect,text') || e.hasAttribute('transform')) ||
      svg.querySelector('animate,animateTransform,animateMotion,[clip-path]')) return false;
  const nodes=[], edges=[];
  for (const g of groups) {
    const rect=g.querySelector('rect'), labels=Array.from(g.querySelectorAll('text'));
    if (!rect || !labels.length || labels.length+1!==g.children.length ||
        g.querySelector('[transform]') || !rect.getBBox().width) return false;
    const {x,y,width:w,height:h}=rect.getBBox();
    nodes.push({g,rect,labels,x,y,w,h,cx:x+w/2,cy:y+h/2});
  }
  function endpoint(p) {
    const matches=nodes.filter(n=>Math.abs(n.cx-p.x)<.5 && Math.abs(n.cy-p.y)<.5);
    return matches.length===1 && matches[0];
  }
  for (const path of paths) {
    if (getComputedStyle(path).fill!=='none' || /[zZ]/.test(path.getAttribute('d')) ||
        (path.getAttribute('d')?.match(/[mM]/g)||[]).length!==1) return false;
    const a=endpoint(path.getPointAtLength(0)), b=endpoint(path.getPointAtLength(path.getTotalLength()));
    if (!a || !b || a===b) return false;
    edges.push({a,b,path,opacity:path.style.opacity});
  }
  const zones=children.filter(e=>e.localName==='rect').map(rect=>{
    const {x,y,width,height}=rect.getBBox();
    return {rect,x,y,width,height};
  });
  const titles=children.filter(e=>e.localName==='text');
  for (const z of zones) {
    z.title=titles.find(t=>{const b=t.getBBox();return b.x>=z.x && b.x<z.x+z.width && b.y>=z.y && b.y<z.y+z.height;});
    if (!z.title) return false;
  }
  if (new Set(zones.map(z=>z.title)).size!==titles.length || zones.length!==titles.length) return false;
  const {x,y,width,height}=svg.viewBox.baseVal;
  const vb={x,y,width,height};
  if (!zones.length) zones.push({...vb});
  for (const n of nodes) {
    const matches=zones.filter(z=>n.cx>=z.x && n.cx<z.x+z.width && n.y>=z.y && n.y<=z.y+z.height+4);
    if (matches.length!==1) return false;
    n.zone=matches[0];
  }
  if (zones.some(z=>!nodes.some(n=>n.zone===z))) return false;
  zones.sort((a,b)=>a.y-b.y || a.x-b.x);
  nodes.sort((a,b)=>a.y-b.y || a.cx-b.cx);
  svg.style.minWidth='0';
  svg.style.width='100%';
  svg.style.maxWidth='100%';
  for (const n of nodes) for (const label of n.labels) {
    if (parseFloat(getComputedStyle(label).fontSize)<12) label.style.fontSize='12px';
  }
  let last=0;
  function layout() {
    const available=svg.clientWidth;
    if (!available || available===last || !groups.every(g=>g.parentNode===svg)) return;
    last=available;
    let top=vb.y+8;
    for (const n of nodes) {
      const bounds=n.labels.map(t=>t.getBBox());
      const left=Math.min(...bounds.map(b=>b.x));
      n.pad=left-n.x;
      n.size=Math.ceil(Math.max(...bounds.map(b=>b.x+b.width))-left+20);
    }
    // A single long label sets the smallest readable viewBox. Otherwise
    // flow rows down the page instead of forcing a horizontal scroll surface.
    const width=Math.max(available,...nodes.map(n=>n.size+48),...titles.map(t=>t.getBBox().width+48));
    const stack=zones.some(z=>z.width*width/vb.width<Math.max(
      z.title?.getBBox().width||0,...nodes.filter(n=>n.zone===z).map(n=>n.size))+28);
    const rows=[];
    for (const z of zones) {
      z.top=null;
      z.left=vb.x+(stack?8:(z.x-vb.x)*width/vb.width);
      z.w=stack?width-16:z.width*width/vb.width;
      z.heading=z.title?.getBBox().width||0;
    }
    for (const band of stack ? zones.map(z=>[z]) : [zones]) {
      let row=[], used=new Map();
      for (const n of nodes) {
        if (!band.includes(n.zone)) continue;
        if (row.length && (n.y!==row[0].y || (used.get(n.zone)||14)+n.size+14>n.zone.w)) {
          rows.push(row);
          row=[]; used.clear();
        }
        row.push(n);
        used.set(n.zone,(used.get(n.zone)||14)+n.size+14);
      }
      if (row.length) rows.push(row);
    }
    // Balance a wrapped row within its group, preserving reading order.
    for (let i=rows.length-1;i>0;i--) {
      const row=rows[i], prev=rows[i-1], z=row[0].zone;
      if (prev[0].y!==row[0].y || [...row,...prev].some(n=>n.zone!==z)) continue;
      let room=z.w-row.reduce((sum,n)=>sum+n.size+14,14);
      while (prev.length>row.length+1 && prev.at(-1).size+14<=room) {
        const n=prev.pop();
        room-=n.size+14;
        row.unshift(n);
      }
    }
    for (const row of rows) {
      const start=top, h=Math.max(...row.map(n=>n.h));
      top+=row.some(n=>n.zone.title && n.zone.top==null)?40:0;
      for (const z of new Set(row.map(n=>n.zone))) {
        z.top??=start;
        z.bottom=top+h+14;
        const items=row.filter(n=>n.zone===z);
        const spare=(z.w-14-items.reduce((w,n)=>w+n.size+14,0))/items.length;
        let left=z.left+14;
        for (const n of items) {
          const w=n.size+spare;
          n.rect.setAttribute('x',n.x+n.pad-10);
          n.rect.setAttribute('width',w);
          n.g.setAttribute('transform','translate('+(left-n.x-n.pad+10)+' '+(top-n.y)+')');
          Object.assign(n,{left,right:left+w,top,bottom:top+n.h,cx:left+w/2,cy:top+n.h/2});
          left+=w+14;
        }
      }
      top+=h+46;
    }
    for (const z of zones) if (z.rect && z.top!=null) {
      for (const [key,value] of Object.entries({x:z.left,y:z.top,width:z.w,height:z.bottom-z.top}))
        z.rect.setAttribute(key,value);
      z.title.setAttribute('transform','translate('+(z.left-z.x)+' '+(z.top-z.y)+')');
    }
    // Use the space between successive rows. Continue down a side gutter
    // when the destination is behind another row. Keep arrowheads and dashes.
    for (const [i,{a,b,path}] of edges.entries()) {
      const [u,v]=a.top<b.top || a.top===b.top && a.cx<b.cx ? [a,b] : [b,a];
      let points;
      if (u.top===v.top && !nodes.some(n=>n.top===u.top && n.cx>u.cx && n.cx<v.cx)) {
        points=[[u.right,u.cy],[v.left,v.cy]];
      } else {
        const lane=u.bottom+10+(i%6)*5;
        const x=u.cx+Math.sign(v.cx-u.cx)*Math.min(20,(u.right-u.left)*.3,Math.abs(v.cx-u.cx)/14);
        const y=v.top-10;
        const across=nodes.some(n=>n.top>u.top && n.top<v.top);
        const end=v.top===u.top ? [v.cx,v.bottom] : [v.cx,v.top];
        points=[[x,u.bottom],[x,lane]];
        if (across) {
          const side=v.cx<vb.x+width/2 ? vb.x+2 : vb.x+width-2;
          points.push([side,lane],[side,y],[v.cx,y]);
        } else if (v.zone.title && v.top===v.zone.top+40 &&
                   v.cx < v.zone.left+v.zone.heading+20) {
          // Go around a group title, then back to the port below its baseline.
          const gutter=v.zone.left+5;
          points.push([gutter,lane],[gutter,y],[v.cx,y]);
        } else points.push([v.cx,lane]);
        points.push(end);
      }
      if (u!==a) points.reverse();
      path.setAttribute('d','M'+points.map(p=>p.join(' ')).join(' L'));
      path.style.strokeLinejoin='round';
    }
    svg.setAttribute('viewBox',[vb.x,vb.y,width,top-vb.y].join(' '));
  }
  layout();
  new ResizeObserver(()=>{ if (svg.clientWidth!==last) nativeFrame(layout); }).observe(svg);
  for (const n of nodes) {
    const highlight=active=>{
      for (const e of edges) {
        if (active && e.a!==n && e.b!==n) e.path.style.opacity='.16';
        else e.path.style.opacity=e.opacity;
      }
    };
    n.g.addEventListener('pointerenter',()=>highlight(true));
    n.g.addEventListener('pointerleave',()=>highlight(false));
    n.g.addEventListener('pointercancel',()=>highlight(false));
  }
  return true;
}`;
