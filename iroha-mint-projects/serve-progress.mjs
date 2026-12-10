// Prototype: run from a trusted server with Google Application Default Credentials.
import http from 'node:http';
import { Readable } from 'node:stream';
import { createReceiver } from './progress-receiver.mjs';
import { sheetsSink } from './sheets-sink.mjs';

export function createProgressServer(handle) {
  return http.createServer(async (req,res)=>{
    if(req.url!=='/progress'){res.writeHead(404).end();return}
    try {
      const acceptsBody=req.method!=='GET'&&req.method!=='HEAD';
      const request=new Request('http://localhost/progress',{method:req.method,headers:req.headers,
        ...(acceptsBody?{body:Readable.toWeb(req),duplex:'half'}:{})});
      const outgoing=await handle(request);
      res.writeHead(outgoing.status,Object.fromEntries(outgoing.headers)).end();
    } catch {
      res.writeHead(500,{'Cache-Control':'no-store'}).end();
    }
  });
}
if (import.meta.main) {
  const origin=process.env.IROHA_TRACKER_ORIGIN;
  if(!origin || new URL(origin).origin!==origin || !origin.startsWith('https://')) throw Error('Configure an exact HTTPS tracker origin');
  const {GoogleAuth}=await import('google-auth-library');
  const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/spreadsheets']});
  const publish=sheetsSink({
    spreadsheetId:process.env.IROHA_SHEET_ID,
    sheetId:Number(process.env.IROHA_SHEET_TAB_ID??0),
    getAccessToken:()=>auth.getAccessToken(),
  });
  const server=createProgressServer(createReceiver({origin,trustedPublicJwk:JSON.parse(process.env.IROHA_DEVICE_PUBLIC_JWK),publish}));
  server.listen(Number(process.env.PORT??8080),'127.0.0.1');
}
