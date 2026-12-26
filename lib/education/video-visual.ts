const tokens=(s:string)=>new Set((s.toLowerCase().match(/[a-z0-9]{3,}/g)||[]).filter(w=>!('the and for with your you this that these from about when where which what have into before after are how can more one two our their they will here also first next now then image images photo photos product shop online website find best good quality high guide com jpg png webp www uploads content'.split(' ').includes(w))));
export function matchPhoto(words:string[],candidates:Map<string,string>,brand:string){
 const terms=tokens(words.join(' '));
 for(const word of tokens(brand))terms.delete(word);
 const scored=Array.from(candidates,([url,label])=>{
  const tags=tokens(label);
  return {url,score:[...terms].filter(t=>tags.has(t)).length};
 }).sort((a,b)=>b.score-a.score);
 if(!scored.length||scored[0].score<2)return;
 return scored[0].url;
}
export function diagram(words:string[],context:string){
 if(!/\bguitars?\b/i.test(context))return;
 const s=words.join(' ').toLowerCase();
 const repeat=(n:number,fn:(i:number)=>string)=>Array.from({length:n},(_,i)=>fn(i)).join('');
 const board=(y:number,w:number)=>'<g transform="translate(210 '+y+')"><rect width="'+w+'" height="114" rx="4" fill="#482d22"/>'+
 repeat(13,i=>'<path stroke="'+(i?'#c58b5b':'#ffedc8')+'" stroke-width="'+(i?3:10)+'" d="M'+(w*2*(1-2**(-i/12)))+' 0v114"/>')+
 repeat(6,i=>'<path stroke="#ffe1aa" stroke-width="'+(1+i*.35)+'" d="M0 '+(12+i*18)+'h'+w+'"/>')+'</g>';
 let art='',labels:[string,number,number][]=[];
 if(/scale length/.test(s)&&/650|six hundred and fifty/.test(s)&&/640|six hundred and forty/.test(s)){
  art=board(203,780)+board(437,768);
  labels=[['650 mm',289,142],['640 mm',289,376],['Nut to 12th fret',410,610]];
 }else if(/\bneck\b/.test(s)&&/width|profile|nut/.test(s)){
  art=repeat(2,i=>'<g transform="translate('+(211+i*478)+' 305)"><path fill="#ca8550" d="M0 0 H386 C382 '+(i?230:135)+' 4 '+(i?230:135)+' 0 0Z"/><rect width="386" y="-38" height="44" rx="5" fill="#502f21"/>'+repeat(6,j=>'<circle fill="#f5d29e" cx="'+(23+j*68)+'" cy="-47" r="7"/>')+'</g>');
  labels=[['Same width, different profiles',578,142],['Shallower',356,457],['Deeper',834,457]];
 }else if(/tricky passage|play that|stretch/.test(s)&&/play|finger|thumb/.test(s)){
  art=board(302,914)+[0,3].map(i=>'<circle cx="'+(263+i*93)+'" cy="350" r="14" fill="#88ffd4"/>').join('')+'<path stroke="#88ffd4" stroke-width="4" fill="none" d="M263 282v-30h279v30"/>';
  labels=[['Try the same passage',556,142],['Can your thumb stay relaxed?',454,501]];
 }else if(/recording|sound sample|audio clip/.test(s)){
  art='<circle cx="288" cy="350" r="71" stroke="#efc282" stroke-width="4" fill="none"/><path d="M271 316l53 34-53 34Z" fill="#efc282"/>'+repeat(72,i=>{const h=15+Math.abs(Math.sin(i*.21)*Math.cos(i*.67))*207;return '<rect fill="#9ee3ce" rx="4" x="'+(408+i*10)+'" y="'+(350-h/2)+'" width="7" height="'+h+'"/>'});
  labels=[['Ask for a sound sample',582,153],['Listen for clarity',408,502]];
 }else if(/availability|in stock/.test(s)&&/return/.test(s)){
  const items=['Availability',/setup|set up/.test(s)?'Setup':'Specifications','Return terms'];
  art=repeat(3,i=>'<g transform="translate(258 '+(246+125*i)+')"><rect width="58" height="58" rx="12" fill="none" stroke="#efc282" stroke-width="4"/><path d="M12 28l12 13 25-27" stroke="#9ee3ce" stroke-width="6" fill="none"/></g>');
  labels=[['Confirm with the seller',535,140],...items.map((x,i):[string,number,number]=>[x,500,248+125*i])];
 }else return;
 return {labels,svg:'<svg xmlns="http://www.w3.org/2000/svg" width="1376" height="774"><linearGradient id="g" x2="100%" y2="100%"><stop stop-color="#092126"/><stop offset="1" stop-color="#18574c"/></linearGradient><rect width="1376" height="774" fill="url(#g)"/>'+art+'</svg>'};
}
