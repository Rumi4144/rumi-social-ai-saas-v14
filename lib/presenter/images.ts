import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
const ids=["alex","morgan","jamie","taylor","jordan","casey","avery","riley","cameron","quinn","skyler","reese","rowan","parker","sage","drew","charlie","finley","emerson","blair","dakota","robin","hayden","remy"];
const cache=new Map<string,Promise<Buffer>>();
async function embedded(name:string){const svg=await readFile(path.join(process.cwd(),"private/presenters",name),"utf8");const data=svg.match(/data:image\/jpeg;base64,([^"']+)/)?.[1];if(!data)throw new Error("Presenter asset unavailable");return Buffer.from(data,"base64");}
export function presenterImage(id:string):Promise<Buffer>{
  if(!ids.includes(id)&&id!=="lucia")throw new Error("Unknown presenter asset");
  let existing=cache.get(id);if(existing)return existing;
  existing=(async()=>{
    if(id==="alex"||id==="morgan")return sharp(await readFile(path.join(process.cwd(),`public/presenters/extra-${id}.png`))).resize(480,420,{fit:"cover"}).jpeg({quality:90}).toBuffer();
    if(id==="lucia")return sharp(await embedded("flamenco-presenter.svg")).resize(480,720).jpeg({quality:90}).toBuffer();
    const index=ids.indexOf(id);return sharp(await embedded("presenter-contact-sheet.svg")).extract({left:index%6*256+3,top:Math.floor(index/6)*256+2,width:250,height:220}).resize(480,420).jpeg({quality:90}).toBuffer();
  })();cache.set(id,existing);existing.catch(()=>cache.delete(id));return existing;
}
type Signature={gray:Buffer;color:Buffer};
async function signature(bytes:Buffer):Promise<Signature>{
  const source=sharp(bytes,{limitInputPixels:20_000_000}).rotate().flatten({background:"#ffffff"}).removeAlpha();
  return{gray:await source.clone().resize(17,16,{fit:"fill"}).greyscale().raw().toBuffer(),color:await source.clone().resize(8,8,{fit:"fill"}).removeAlpha().toColourspace("srgb").raw().toBuffer()};
}
function similar(a:Signature,b:Signature){let bits=0,color=0;for(let y=0;y<16;y++)for(let x=0;x<16;x++){const k=y*17+x;if((a.gray[k]>a.gray[k+1])!==(b.gray[k]>b.gray[k+1]))bits++;}if(a.color.length!==b.color.length)return false;for(let i=0;i<a.color.length;i++)color+=Math.abs(a.color[i]-b.color[i]);return bits<=12&&color/a.color.length<9;}
let signatures:Promise<Array<{id:string;value:Signature}>>|undefined;
/** Detect direct/re-encoded catalog uploads; deliberately transformed old copies cannot be made secret retroactively. */
export async function identifyCatalogImage(bytes:Buffer):Promise<string|undefined>{
  const uploaded=await signature(bytes);
  signatures ||= (async()=>{
    const values=await Promise.all([...ids,"lucia"].map(async id=>({id,value:await signature(await presenterImage(id))})));
    // Recognize old browser canvas crops (including Alex/Morgan's sheet cells),
    // original private photo and full contact sheet as well as new raster routes.
    const sheet=await embedded("presenter-contact-sheet.svg");
    for(let index=0;index<24;index++)values.push({id:ids[index],value:await signature(await sharp(sheet).extract({left:index%6*256+3,top:Math.floor(index/6)*256+2,width:250,height:220}).toBuffer())});
    values.push({id:"lucia",value:await signature(await embedded("flamenco-presenter.svg"))},{id:"contact-sheet",value:await signature(sheet)});
    return values;
  })();
  return(await signatures).find(item=>similar(uploaded,item.value))?.id;
}
