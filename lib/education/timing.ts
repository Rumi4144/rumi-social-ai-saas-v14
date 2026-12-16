export const groups=(seconds:number)=>Math.min(6,Math.max(2,Math.round(seconds/21)));
export function scenes(script:string,seconds:number,target=seconds){
 const paragraphs=script.trim().split(/\n\s*\n/).filter(Boolean);
 const words=script.trim().split(/\s+/);
 const count=groups(target);
 const structured=paragraphs.length===count+2;
 let cursor=0;
 return Array.from({length:count+2},(_,i)=>{
  const bounds=[0,...Array.from({length:count},(_,j)=>.14+.77*j/count),.91,1];
  const start=cursor;
  cursor=structured?cursor+paragraphs[i].trim().split(/\s+/).length:Math.round(words.length*bounds[i+1]);
  const part=words.slice(start,cursor);
  const title=part.join(' ').split(/[.!?]/)[0].split(' ').slice(0,6).join(' ').replace(/[,;:]$/,'');
  return {start:seconds*start/words.length,end:seconds*cursor/words.length,title,words:part};
 });
}
