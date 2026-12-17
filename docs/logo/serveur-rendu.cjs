// Rend le logo en 3D (three.js) : node docs/logo/serveur-rendu.cjs, ouvrir http://127.0.0.1:5199, les PNG arrivent dans docs/logo/sortie/ (à copier dans public/).
const http=require('http'),fs=require('fs'),path=require('path');
http.createServer((q,r)=>{
  if(q.method==='POST'&&q.url.startsWith('/save/')){const name=path.basename(q.url.slice(6));const ch=[];q.on('data',c=>ch.push(c));q.on('end',()=>{fs.mkdirSync(path.join(__dirname,'sortie'),{recursive:true});fs.writeFileSync(path.join(__dirname,'sortie',name),Buffer.concat(ch));r.end('ok '+name)});return}
  // Image d'aperçu de partage (1200 × 630) : http://127.0.0.1:5199/apercu ; elle lit le logo dans public/.
  if(q.url.startsWith('/public/')){r.setHeader('Content-Type','image/png');r.end(fs.readFileSync(path.join(__dirname,'..','..','public',path.basename(q.url))));return}
  r.setHeader('Content-Type','text/html; charset=utf-8');r.end(fs.readFileSync(path.join(__dirname,q.url.startsWith('/apercu')?'apercu-partage.html':'rendu-logo.html')));
}).listen(5199,'127.0.0.1',()=>console.log('pret'));
