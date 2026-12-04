import {shortPathValid} from '../assets/veto-short-protocol.js';
export function onRequest({request,env,next}) {
  const url=new URL(request.url);
  const pc = /^\/[1-9]\d?\/?$/.test(url.pathname);
  if(!['GET','HEAD'].includes(request.method)||(!pc&&!shortPathValid(url.pathname)))return next();
  // Fetch the canonical asset internally to keep the original short address.
  url.pathname=pc?'/pc':'/veto';
  return env.ASSETS.fetch(new Request(url,request));
}
