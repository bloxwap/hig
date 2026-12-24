import {basePath as base} from '../apps/docs/site-config.mjs';
import {createServer} from 'node:http';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
const root=resolve('apps/docs/dist');
const server=createServer((req,res)=>{const url=new URL(req.url,'http://localhost');if(!url.pathname.startsWith(base+'/')){res.writeHead(404).end();return;}let path=resolve(root,'.'+decodeURIComponent(url.pathname.slice(base.length)));if(path!==root&&!path.startsWith(root+'/')){res.writeHead(404).end();return;}if(existsSync(path)&&statSync(path).isDirectory())path+='/index.html';if(!existsSync(path)){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.txt':'text/plain','.svg':'image/svg+xml','.png':'image/png','.xml':'application/xml'})[extname(path)]??'application/octet-stream');res.end(readFileSync(path));});
server.listen(Number(process.env.HIG_DOCS_PORT??4174),'127.0.0.1',()=>{const address=server.address();if(address&&typeof address==='object')console.log(`http://127.0.0.1:${address.port}${base}/`);});
