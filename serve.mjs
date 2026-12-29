import http from "node:http";
import {createReadStream} from "node:fs";
import {stat} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
const base=fileURLToPath(new URL("./dist/",import.meta.url));
const port=Number(process.env.PORT||4185);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("PORT must be 1024–65535");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".png":"image/png",".jpg":"image/jpeg",".woff2":"font/woff2",".ttf":"font/ttf",".txt":"text/plain; charset=utf-8"};
http.createServer(async(req,res)=>{
  if(!["GET","HEAD"].includes(req.method)){res.writeHead(405,{Allow:"GET, HEAD"}).end();return}
  try{
    const url=new URL(req.url,"http://127.0.0.1"), decoded=decodeURIComponent(url.pathname);
    const relative=decoded.replace(/^\/+/, ""), root=path.resolve(base);
    let dest=path.resolve(root,relative);
    if(dest!==root&&!dest.startsWith(root+path.sep)){res.writeHead(403).end();return}
    let info=await stat(dest);if(info.isDirectory()){dest=path.join(dest,"index.html");info=await stat(dest)}
    if(!info.isFile()){res.writeHead(404).end();return}
    res.writeHead(200,{"Content-Type":mime[path.extname(dest)]||"application/octet-stream","Content-Length":info.size,"X-Content-Type-Options":"nosniff","Cache-Control":"no-cache"});
    if(req.method==="HEAD"){res.end();return}createReadStream(dest).pipe(res);
  }catch{res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8"}).end("Not found")}
}).listen(port,"127.0.0.1",()=>console.log("Garden local: http://127.0.0.1:"+port+"/app/"));
