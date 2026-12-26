import {createRequire} from 'node:module';
import test from 'node:test'; import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validate,html,run,classifyError,reportSummary} from '../hush.js';
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
const recipe={name:'x',steps:[{action:'screenshot'}]};
const blocked={launchPersistentContext:async()=>{throw Error('spawn chromium EPERM')}};
async function workspace(fn){const root=await mkdtemp(path.join(os.tmpdir(),'hush-test-'));try{await fn(root,path.join(root,'out'));}finally{await rm(root,{recursive:true,force:true})}}
test('accepts valid recipe',()=>assert.doesNotThrow(()=>validate(recipe)));
test('rejects unknown action',()=>assert.throws(()=>validate({name:'x',steps:[{action:'invent'}]}),/unsupported/));
test('rejects malformed offline value',()=>assert.throws(()=>validate({name:'x',steps:[{action:'offline',value:'false'}]}),/boolean/));
test('rejects missing selector',()=>assert.throws(()=>validate({name:'x',steps:[{action:'fill',value:'a'}]}),/selector/));
test('escapes report content',()=>assert.ok(!html({name:'<script>',status:'passed',started:'now',steps:[]}).includes('<script>')));
test('text checks describe the assertion without exposing inputs or browser errors', () => workspace(async (root, output) => {
  const check = {action:'expectText', selector:'#synthetic-selector', value:'synthetic-value'};
  assert.throws(() => validate({name:'x', steps:[{...check, description:42}]}), /description/);
  let calls = 0;
  const page = {
    on() {}, async screenshot() {},
    async waitForFunction(_, {selector, value}) {
      if (++calls === 3) throw Error(`Failed at ${selector} for ${value}`);
    },
  };
  const chromium = {async launchPersistentContext() {
    return {pages:() => [page], async setOffline() {}, async close() {}};
  }};
  const report = await run({name:'checks', steps:[
    {...check, description:'Saved <note> & title'}, check, {...check, description:'Note after restart'},
  ]}, {output, chromium});
  assert.equal(report.status, 'failed');
  const json = await readFile(path.join(output, 'report.json'), 'utf8');
  const markup = await readFile(path.join(output, 'report.html'), 'utf8');
  assert.deepEqual(JSON.parse(json).steps.map(s => s.description), [
    'Saved <note> & title', 'Check that the expected text is visible', 'Note after restart',
  ]);
  assert.match(markup, /passed<\/b> expectText — Saved &lt;note&gt; &amp; title/);
  assert.match(markup, /failed<\/b> expectText — Note after restart/);
  assert.doesNotMatch(json + markup + reportSummary(report), /synthetic-selector|synthetic-value/);
}));
test('expectValue validates the selector, value and optional description', () => {
  const check = fields => validate({name:'x', steps:[{action:'expectValue', ...fields}]});
  assert.throws(() => check({value:''}), /selector/);
  assert.throws(() => check({selector:'input', value:0}), /value required/);
  assert.throws(() => check({selector:'input', value:'', description:42}), /description/);
});
test('expectValue checks the exact live value after editing and clearing a textarea', t => workspace(async (root, output) => {
  const chromium = {async launchPersistentContext(...args) {
    const context = await createRequire(import.meta.url)('playwright').chromium.launchPersistentContext(...args);
    await context.pages()[0].setContent('<textarea id="note">original</textarea>');
    return context;
  }};
  const fill = value => ({action:'fill', selector:'#note', value});
  const check = value => ({action:'expectValue', selector:'#note', value});
  const report = await run({name:'edit', steps:[
    fill(''), check(''), fill('edited offline'), check('edited offline'),
    {...check('edited'), description:'  Check the whole note  '}, {action:'screenshot'},
  ]}, {output, chromium});
  if (report.status === 'environment-blocked') return t.skip('Chromium unavailable');
  assert.equal(report.status, 'failed');
  assert.deepEqual(report.steps.map(s => s.status), ['passed', 'passed', 'passed', 'passed', 'failed']);
  assert.equal(report.steps[1].description, 'Check that the control has the expected value');
  assert.deepEqual(report.steps[4], {index:5, action:'expectValue', status:'failed',
    description:'Check the whole note', detail:'Timed out waiting for the expected value.'});
  assert.doesNotMatch(JSON.stringify(report) + await readFile(path.join(output, 'report.html'), 'utf8'), /#note|edited/);
}));
const selectBrowser = {async launchPersistentContext(...args) {
  const context = await createRequire(import.meta.url)('playwright').chromium.launchPersistentContext(...args);
  await context.pages()[0].setContent(`
    <p>Status: <select id="status"><option value="d" selected>Draft</option>
      <option value="p">Published</option><option value="r" label="In review">Internal</option></select> today</p>
    <button onclick="document.querySelector('#status').value='r'">Review</button>
    <div><select style="visibility:hidden"><option>Internal</option></select>
      <select size="1"><option label="">Fallback</option></select></div>
    <select multiple><option>One</option><option>Two</option></select>
    <select size="2"><option selected>First</option><option>Second</option></select>`);
  return context;
}};
test('expectText excludes unselected dropdown options from paragraph text', t => workspace(async (root, output) => {
  const check = value => ({action:'expectText', selector:'p', value});
  const report = await run({name:'status', steps:[check('Draft'), check('Published')]}, {output, chromium:selectBrowser});
  if (report.status === 'environment-blocked') return t.skip('Chromium unavailable');
  assert.deepEqual(report.steps.map(s => s.status), ['passed', 'failed']);
  assert.equal(report.steps[1].detail, 'Timed out waiting for the expected text.');
}));
test('expectText uses the live dropdown label and keeps listbox text', t => workspace(async (root, output) => {
  const check = (selector, value) => ({action:'expectText', selector, value});
  const report = await run({name:'labels', steps:[
    check('p', 'Status: Draft today'), {action:'click', selector:'button'},
    check('#status', 'In review'), check('p', 'Status: In review today'),
    {action:'expectValue', selector:'#status', value:'r'},
    check('div', 'Fallback'), check('[multiple]', 'Two'), check('[size="2"]', 'Second'),
    check('body', 'Internal'),
  ]}, {output, chromium:selectBrowser});
  if (report.status === 'environment-blocked') return t.skip('Chromium unavailable');
  assert.equal(report.steps.length, 9);
  assert.equal(report.steps[8].detail, 'Timed out waiting for the expected text.');
}));
test('expectText checks visible text through display:contents', t => workspace(async (root, output) => {
  const chromium = {async launchPersistentContext(...args) {
    const context = await createRequire(import.meta.url)('playwright').chromium.launchPersistentContext(...args);
    await context.pages()[0].setContent(`
      <p>ordinary</p>
      <div id="note" style="display:contents">edited <i hidden>lost</i><span><b>offline</b></span></div>
      <div hidden><span id="hidden" style="display:contents">lost</span></div>`);
    return context;
  }};
  const check = (selector, value) => ({action:'expectText', selector, value});
  const report = await run({name:'visibility', steps:[
    check('p', 'ordinary'), check('#note', 'edited offline'), check('#hidden', 'lost'),
  ]}, {output, chromium});
  if (report.status === 'environment-blocked') return t.skip('Chromium unavailable');
  assert.deepEqual(report.steps.map(s => s.status), ['passed', 'passed', 'failed']);
  assert.equal(report.steps[2].detail, 'Timed out waiting for the expected text.');
}));
test('expectText ignores transparent descendants without losing visible matches', t => workspace(async (root, output) => {
  const chromium = {async launchPersistentContext(...args) {
    const context = await createRequire(import.meta.url)('playwright').chromium.launchPersistentContext(...args);
    await context.pages()[0].setContent(`
      <div id="result">Saved<span style="opacity:0">edited offline</span><span style="color:transparent">edited offline</span></div>
      <div id="mixed"><span style="opacity:0">edited offline</span>edited <b>offline</b></div>
      <div id="spaced">edited <span style="opacity:0"><b>old</b></span> offline</div>
      <div id="wrapper" style="display:contents">edited <b>offline</b></div>`);
    return context;
  }};
  const check = (selector, value) => ({action:'expectText', selector, value});
  const report = await run({name:'offline edit', steps:[
    check('#result', 'Saved'), check('#mixed', 'edited offline'), check('#wrapper', 'ited off'),
    check('#spaced', 'edited offline'), check('#result', 'edited offline'), {action:'screenshot'},
  ]}, {output, chromium});
  if (report.status === 'environment-blocked') return t.skip('Chromium unavailable');
  assert.deepEqual(report.steps.map(s => s.status), ['passed', 'passed', 'passed', 'passed', 'failed']);
  assert.equal(report.steps[4].detail, 'Timed out waiting for the expected text.');
}));
test('writes blocked setup report',()=>workspace(async(root,out)=>{const r=await run(recipe,{output:out,chromium:blocked});assert.equal(r.status,'environment-blocked');assert.equal(JSON.parse(await readFile(path.join(out,'report.json'))).status,r.status)}));
test('classifies only known restrictions as blocked',()=>{assert.equal(classifyError('setup',Error('spawn chromium EPERM')),'environment-blocked');assert.equal(classifyError('journey',Error('net::ERR_NETWORK_ACCESS_DENIED'),'goto'),'environment-blocked');assert.equal(classifyError('setup',Error('bug')),'failed');assert.equal(classifyError('evidence',Error('spawn chromium EPERM')),'failed');assert.equal(classifyError('journey',Error('net::ERR_NETWORK_ACCESS_DENIED'),'screenshot'),'failed');assert.equal(classifyError('journey',Error('assertion timed out'),'expectText'),'failed')});
test('missing Chromium blocks launch but not unrelated failures', () => workspace(async (root, out) => {
  const error = Error("browserType.launchPersistentContext: Executable doesn't exist at /fixture/chromium");
  const chromium = {async launchPersistentContext() { throw error; }};
  const report = await run(recipe, {output:out, chromium});
  assert.equal(report.status, 'environment-blocked');
  assert.equal(report.steps[0].status, report.status);
  assert.match(await readFile(path.join(out,'report.html'),'utf8'), /environment-blocked/);
  for (const action of ['restart','import']) assert.equal(classifyError('journey',error,action), report.status);
  assert.equal(classifyError('journey',error,'expectText'), 'failed');
  assert.equal(classifyError('setup',Error('ENOENT: missing fixture')), 'failed');
}));
test('CLI accepts a UTF-8 BOM before recipe JSON', () => workspace(async (root, output) => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  await writeFile(path.join(root, 'recipe.json'), '\uFEFF' + JSON.stringify(recipe));
  const result = spawnSync(process.execPath, [cli, 'recipe.json', output], {
    cwd:root, encoding:'utf8', timeout:10000,
    env:{...process.env, PLAYWRIGHT_BROWSERS_PATH:path.join(root, 'empty-browsers')},
  });
  assert.equal(result.stdout, 'environment-blocked: x\n');
  assert.equal(JSON.parse(await readFile(path.join(output, 'report.json'))).name, recipe.name);
}));
test('CLI prints a relative report path only after writing evidence', () => workspace(async root => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  await writeFile(path.join(root, 'recipe.json'), JSON.stringify(recipe));
  const invoke = () => spawnSync(process.execPath, [cli, 'recipe.json', 'my run'], {
    cwd:root, encoding:'utf8', timeout:10000,
    env:{...process.env, PLAYWRIGHT_BROWSERS_PATH:path.join(root, 'empty-browsers')},
  });
  const blockedRun = invoke();
  assert.equal(blockedRun.status, 2);
  assert.equal(blockedRun.stdout, 'environment-blocked: x\n');
  const file = path.join('my run', 'report.html');
  assert.equal(blockedRun.stderr, 'Environment blocked at setup\nReport: ' + file + '\n');
  assert.match(await readFile(path.join(root, file), 'utf8'), /data-status="environment-blocked"/);
  const refused = invoke();
  assert.equal(refused.status, 2);
  assert.doesNotMatch(refused.stderr, /Report:/);
}));

test('summary distinguishes a blocked step from a cleanup failure without disclosing details', () => {
  const report = {status:'failed', steps:[
    {index:2, action:'restart', status:'environment-blocked', detail:'private'},
    {action:'cleanup', status:'failed', detail:'private'},
  ]};
  assert.equal(reportSummary(report), [
    'Environment blocked at step 2 (restart)', 'Failure during cleanup',
    'Report: ' + path.join('hush-evidence', 'report.html'),
  ].join('\n'));
  assert.match(html(report), /data-status="failed"/);
  assert.match(reportSummary(report, 'run\nname'), /run\\u000aname/);
});

test('unexpected setup error fails',()=>workspace(async(root,out)=>{const chromium={launchPersistentContext:async()=>{throw Error('unexpected launch bug')}};const r=await run(recipe,{output:out,chromium});assert.equal(r.status,'failed');assert.match(r.steps.at(-1).detail,/unexpected launch bug/)}));
test('browser log write error fails',()=>workspace(async(root,out)=>{const chromium={launchPersistentContext:async()=>{await mkdir(path.join(out,'browser.log'));throw Error('launch bug')}};const r=await run(recipe,{output:out,chromium});assert.equal(r.status,'failed');assert.ok(r.steps.some(s=>s.action==='evidence'&&s.status==='failed'))}));
test('report write error rejects',()=>workspace(async(root,out)=>{const chromium={launchPersistentContext:async()=>{await mkdir(path.join(out,'report.json'));throw Error('launch bug')}};await assert.rejects(run(recipe,{output:out,chromium}))}));
test('evidence failure wins over known restriction',()=>workspace(async(root,out)=>{const chromium={launchPersistentContext:async()=>{await mkdir(path.join(out,'browser.log'));throw Error('spawn chromium EPERM')}};const r=await run(recipe,{output:out,chromium});assert.equal(r.status,'failed');assert.ok(r.steps.some(s=>s.action==='evidence'));assert.ok(r.steps.some(s=>s.status==='environment-blocked'))}));

test('browser cleanup failure is retained in both failure reports', () => workspace(async (root, out) => {
  const page = { on() {}, async screenshot() {} };
  const chromium = { async launchPersistentContext() {
    return { pages: () => [page], async setOffline() {}, async close() { throw Error('Synthetic close failure'); } };
  } };
  const report = await run(recipe, {output:out, chromium});
  assert.equal(report.status, 'failed');
  assert.equal(report.steps[0].status, 'passed');
  assert.deepEqual(report.steps.at(-1), {action:'cleanup', status:'failed', detail:'Cannot close browser context: Synthetic close failure'});
  assert.equal(JSON.parse(await readFile(path.join(out,'report.json'),'utf8')).status, 'failed');
  assert.match(await readFile(path.join(out,'report.html'),'utf8'), /Synthetic close failure/);
}));
test('existing directory is preserved',()=>workspace(async(root,out)=>{await mkdir(out);await writeFile(path.join(out,'report.json'),'keep');await assert.rejects(run(recipe,{output:out,chromium:blocked}),{code:'EEXIST'});assert.equal(await readFile(path.join(out,'report.json'),'utf8'),'keep')}));
test('existing file is preserved',()=>workspace(async(root,out)=>{await writeFile(out,'keep');await assert.rejects(run(recipe,{output:out,chromium:blocked}),{code:'EEXIST'});assert.equal(await readFile(out,'utf8'),'keep')}));
test('fixture within existing output is preserved',()=>workspace(async(root,out)=>{await mkdir(out);const fixture=path.join(out,'backup.bin');await writeFile(fixture,'fixture');const r={name:'x',steps:[{action:'import',selector:'input',fixture}]};await assert.rejects(run(r,{output:out,chromium:blocked}),{code:'EEXIST'});assert.equal(await readFile(fixture,'utf8'),'fixture')}));
test('concurrent reservations allow exactly one run',()=>workspace(async(root,out)=>{const results=await Promise.allSettled([run(recipe,{output:out,chromium:blocked}),run(recipe,{output:out,chromium:blocked})]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&x.reason.code==='EEXIST').length,1)}));
test('repeated run rejects and preserves prior report',()=>workspace(async(root,out)=>{await run(recipe,{output:out,chromium:blocked});const before=await readFile(path.join(out,'report.json'),'utf8');await assert.rejects(run(recipe,{output:out,chromium:blocked}),{code:'EEXIST'});assert.equal(await readFile(path.join(out,'report.json'),'utf8'),before)}));
test('import survives restart in the fresh profile',()=>workspace(async(root,out)=>{
  const profiles=new Map();
  const launches=[];
  function context(profile) {
    const state=profiles.get(profile) ?? {text:'original'};
    profiles.set(profile,state);
    const page={
      url:()=> 'http://example.test/',
      goto:async()=>{},
      on:()=>{},
      locator:()=>({click:async()=>{},setInputFiles:async()=>{state.text='restored'}}),
      waitForEvent:async()=>({saveAs:async file=>writeFile(file,'synthetic backup')}),
      waitForFunction:async(_fn,arg)=>{if(!state.text.includes(arg.value)) throw Error('restored content missing after restart')},
      screenshot:async()=>{}
    };
    return {pages:()=>[page],newPage:async()=>page,setOffline:async()=>{},close:async()=>{}};
  }
  const chromium={
    launchPersistentContext:async profile=>{launches.push(profile);return context(profile)},
    launch:async()=>({newContext:async()=>context('ephemeral'),close:async()=>{}})
  };
  const journey={name:'synthetic import restart',steps:[
    {action:'goto',url:'http://example.test/'},
    {action:'export',selector:'#export'},
    {action:'import',selector:'#import'},
    {action:'restart'},
    {action:'expectText',selector:'#content',value:'restored'}
  ]};
  const report=await run(journey,{output:out,chromium});
  assert.equal(report.status,'passed');
  assert.equal(new Set(launches).size,2);
}));
