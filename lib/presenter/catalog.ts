import "server-only";
import { PACKAGE_CATALOG, TRIAL_PACKAGE, canonicalPlan } from "@/lib/billing/packages";
import { presenterImage, identifyCatalogImage } from "./images";
import type { PresenterCatalogResponse } from "./catalog-types";

export type PresenterAccess = { organizationId: string; plan?: string | null; status?: string | null };
const names = ["Alex","Morgan","Jamie","Taylor","Jordan","Casey","Avery","Riley","Cameron","Quinn","Skyler","Reese","Rowan","Parker","Sage","Drew","Charlie","Finley","Emerson","Blair","Dakota","Robin","Hayden","Remy"];
export const PUBLIC_PRESENTER_IDS = names.map(name => name.toLowerCase());
import { PresenterAccessError } from "./errors";
export { PresenterAccessError } from "./errors";
function privateAccess(organizationId: string) {
  return Boolean(organizationId && (process.env.PRIVATE_PRESENTER_ORGANIZATION_IDS || "").split(",").map(value=>value.trim()).filter(Boolean).includes(organizationId));
}
export function getPresenterCatalog(access: PresenterAccess): PresenterCatalogResponse {
  const publicLimit = access.status === "active" && access.plan !== "trial" ? PACKAGE_CATALOG[canonicalPlan(access.plan)].presenterOptions : TRIAL_PACKAGE.presenterOptions;
  const presenters = names.slice(0,publicLimit).map(name=>({id:name.toLowerCase(),name,imageUrl:`/api/presenters/images/${name.toLowerCase()}`,private:false}));
  if(privateAccess(access.organizationId))presenters.push({id:"lucia",name:"Lucia",imageUrl:"/api/presenters/images/lucia",private:true});
  return {publicLimit,publicCount:publicLimit,presenters,uploadsAllowed:customPresenterAllowed(access)};
}
function customPresenterAllowed(access:PresenterAccess){return access.status==="active"&&access.plan!=="trial"&&PACKAGE_CATALOG[canonicalPlan(access.plan)].presenterUploads;}
export function assertCustomPresenterAccess(access:PresenterAccess){
  if(!customPresenterAllowed(access))throw new PresenterAccessError("Custom presenters are included with Business and Agency. Choose a presenter from your gallery or upgrade.",403,"CUSTOM_PRESENTER_NOT_ALLOWED");
}
export function assertPresenterAccess(access: PresenterAccess, id: string) {
  if(!getPresenterCatalog(access).presenters.some(item=>item.id===id))throw new PresenterAccessError();
}
/** Only called for NEW selection. Paid jobs keep their resolved image snapshot. */
export async function resolvePresenterSelection(input: PresenterAccess & { presenterId?: string; characterImage?: string }): Promise<{presenterId?:string;characterImage?:string}> {
  if(input.presenterId && input.characterImage)throw new PresenterAccessError("Choose a catalog presenter or upload a photo, not both.",400,"PRESENTER_AMBIGUOUS");
  if(input.presenterId){assertPresenterAccess(input,input.presenterId);return{presenterId:input.presenterId,characterImage:`data:image/jpeg;base64,${(await presenterImage(input.presenterId)).toString("base64")}`};}
  if(!input.characterImage)return{};
  const image=input.characterImage;
  // Older clients used these paths. Resolve them locally; never fetch a browser URL.
  let id:string|undefined;
  if(!image.startsWith("data:")){
    let pathname:string;
    try { const url=new URL(image,"https://rumisocialai.com");pathname=url.pathname; } catch { throw new PresenterAccessError("Upload a PNG, JPEG or WebP presenter photo.",400); }
    id=pathname.match(/^\/api\/presenters\/images\/([a-z]+)$/)?.[1] || (pathname==="/presenters/flamenco-presenter.svg"?"lucia":pathname==="/presenters/extra-alex.png"?"alex":pathname==="/presenters/extra-morgan.png"?"morgan":undefined);
    if(!id)throw new PresenterAccessError("Upload a presenter photo from your device or choose one from the gallery.",400,"PRESENTER_UPLOAD_REQUIRED");
  }else{
    if(image.length>2_000_000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image))throw new PresenterAccessError("Upload a PNG, JPEG or WebP presenter photo.",400);
    try { id=await identifyCatalogImage(Buffer.from(image.slice(image.indexOf(",")+1),"base64")); }
    catch(error){if(error instanceof PresenterAccessError)throw error;throw new PresenterAccessError("This presenter photo could not be read. Upload a PNG, JPEG or WebP photo.",400);}
  }
  if(id){if(id==="contact-sheet")throw new PresenterAccessError("Choose an individual presenter from the gallery.",400);assertPresenterAccess(input,id);return{presenterId:id,characterImage:`data:image/jpeg;base64,${(await presenterImage(id)).toString("base64")}`};}
  assertCustomPresenterAccess(input);
  return{characterImage:image};
}
