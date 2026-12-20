import {randomUUID} from 'node:crypto'; import http from 'node:http'; import {readFile} from 'node:fs/promises'; import {reportSummary, run} from '../hush.js';
async function readNoteState(page, {selector, value}) {
  if (selector !== '#value' || value !== 'edited offline') return;
  return page.evaluate(() => ({
    noteAbsent: localStorage.getItem('note') === null,
    displayEmpty: document.querySelector('#value')?.textContent === '',
  }));
}

let build=1;
const server=http.createServer(async(req,res)=>{try{if(req.url==='/switch' && req.method==='POST'){build=2;res.end('switched');return} const file=req.url==='/sw.js'?'sw.js':'index.html';res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':'text/html'); let text=await readFile(new URL(file,import.meta.url),'utf8'); if(file==='index.html') { text=text.replace('Synthetic notes',`Synthetic notes build ${build}`); if (build===2 && process.env.HUSH_INJECT_LOSS) text=text.replace('<script>', '<script>localStorage.removeItem("note");'); } res.end(text);}catch{res.writeHead(500).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r)); const url=`http://127.0.0.1:${server.address().port}/`;
try {
  const output = `example-evidence-${randomUUID()}`;
  const report = await run({name:'Synthetic note survival and upgrade',steps:[
    {action:'goto',url},
    {action:'serviceWorkerReady'},
    {action:'fill',selector:'#note',value:'seed'},
    {action:'click',selector:'#save'},
    {action:'expectText',description:'The saved note appears on the page',selector:'#value',value:'seed'},
    {action:'offline',value:true},
    {action:'fill',selector:'#note',value:'edited offline'},
    {action:'click',selector:'#save'},
    {action:'reload'},
    {action:'expectText',description:'The offline edit survives a reload',selector:'#value',value:'edited offline'},
    {action:'restart'},
    {action:'expectText',description:'The offline edit survives a browser restart',selector:'#value',value:'edited offline'},
    {action:'offline',value:false},
    {action:'switchBuild',url:url+'switch'},
    {action:'reload'},
    {action:'expectText',description:'The heading identifies the upgraded build',selector:'h1',value:'build 2'},
    {action:'expectText',description:'The offline edit survives the upgrade',selector:'#value',value:'edited offline',readTimeoutEvidence:process.env.HUSH_INJECT_LOSS ? readNoteState : undefined},
    {action:'export',selector:'#export'},
    {action:'import',selector:'#import'},
    {action:'expectText',description:'The exported note appears in a fresh profile',selector:'#value',value:'edited offline'},
    {action:'restart'},
    {action:'expectText',description:'The imported note survives a restart',selector:'#value',value:'edited offline'},
    {action:'import',selector:'#import',fixture:process.env.HUSH_FIXTURE || 'examples/fixtures/note-v1.json'},
    {action:'expectText',description:'The older backup loads in a fresh profile',selector:'#value',value:'old backup fixture'},
    {action:'restart'},
    {action:'expectText',description:'The older backup survives a restart',selector:'#value',value:'old backup fixture'},
    {action:'screenshot'},
  ]}, {output});
  console.log(report.status);
  console.error(reportSummary(report, output));
  process.exitCode = report.status === 'passed' ? 0 : report.status === 'failed' ? 1 : 2;
} finally {
  server.closeAllConnections();
  server.close();
}
