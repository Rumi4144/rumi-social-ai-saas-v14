export type Source = {projectId:string; domain:string; verified:boolean};
export type Business = {id:string; name:string; workspace:string; organizationId:string; domain:string};

export function domainOf(value:string|null) {
  if (!value) return "";
  try {
    const url = new URL(value.includes("://") ? value : "https://" + value);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return "";
    return url.hostname.toLowerCase().replace(/^www\./,"").replace(/\.$/,"");
  } catch { return ""; }
}

export function candidates(source:Source, businesses:Business[]) {
  const domain = domainOf(source.domain);
  const matches = source.verified && domain ? businesses.filter(b=>b.domain===domain) : [];
  return { matched:matches.length>0, options:matches.length ? matches : businesses };
}

export function preferenceKey(user:string, source:Source) {
  return JSON.stringify(["zoe-route-v1",user,source.projectId,domainOf(source.domain),source.verified]);
}
export function fingerprint(b:Business) {
  return JSON.stringify([b.organizationId,b.id,b.domain,b.name,b.workspace]);
}
export function suggest(source:Source, businesses:Business[], saved:string|null) {
  const {matched,options}=candidates(source,businesses);
  return options.find(b=>fingerprint(b)===saved)?.id || (matched && options.length===1 ? options[0].id : "");
}
